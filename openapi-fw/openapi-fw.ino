/*
 * StackChan HTTP API Firmware
 * Turns StackChan into a WiFi-controlled robot with HTTP endpoints
 * for face expressions, servo, camera, audio, and touch.
 *
 * Hardware: M5Stack StackChan (CoreS3 ESP32-S3)
 * All AI/ML runs on a host computer — this firmware is the "dumb terminal".
 *
 * API endpoints:
 *   GET /           — control panel
 *   GET /face       — set expression (neutral/happy/sad/angry/sleepy/doubt/love/eyeroll)
 *   GET /servo      — move servos (yaw, pitch, speed)
 *   GET /camera     — capture JPEG photo
 *   GET /status     — device status JSON
 *   GET /home       — center servos
 *   GET /touch      — touch sensor readings
 *   GET /record     — record audio (WAV)
 *   GET /stream     — stream mic PCM to host via TCP
 *   GET /play       — play WAV from URL (streaming, up to 2MB/62s)
 *   GET /speech     — display subtitle text
 *   GET /volume     — mic volume level
 */
#include <M5StackChan.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <esp_camera.h>
#include <Avatar.h>
#include <Face.h>
#include <HTTPClient.h>

#include "config.h"

void updateLipSync();

using namespace m5avatar;

// ============ Custom Face ============
// 7 expressions: happy ^^, sad, love (heart eyes + blush), angry,
// sleepy (Zzz), doubt (?), eyeroll
// Base: rectangular eyes + horizontal line mouth + no eyebrows

// Custom expressions beyond the library's built-in set.
// Rendered only when avatar is Neutral, so reverting to Neutral
// automatically restores the custom face.
String g_customExpr = "";

// Subtitle system (replaces the library's Balloon which is too small for CJK)
// Layout is done once in handleSpeech; render thread only reads static arrays.
const int SUB_MAX_LINES = 16;
char g_subLines[SUB_MAX_LINES][64];
int g_subLineChars[SUB_MAX_LINES];
volatile int g_subNLines = 0;
int g_subTotalChars = 0;
unsigned long g_speechStart = 0;
unsigned long g_speechDurMs = 0;

// ============ 三态 UI 状态机 ============
// Arduino 的 .ino 只会自动前置函数原型，不会前置变量声明，
// 所以这些必须在任何使用它们的函数之前定义。
//
// IDLE      待机：表情全屏 + 底部两个按钮
// RECORDING 录音：表情保留，嘴随音量开合，顶部倒计时
// DRAFT     草稿：表情隐藏，文字全屏 6 行 + 底部两个按钮
enum UiMode { UI_IDLE = 0, UI_RECORDING = 1, UI_DRAFT = 2 };
volatile bool g_joined = false;
unsigned long lastInteraction = 0;
constexpr unsigned long JOIN_IDLE_MS = 300000UL;
volatile UiMode g_uiMode = UI_IDLE;
volatile bool g_uiDirty = true;

// 草稿内容（最多 6 行，每行约 18 汉字）
const int DRAFT_MAX_LINES = 6;
const int DRAFT_LINE_BYTES = 80;
char g_draftLines[DRAFT_MAX_LINES][DRAFT_LINE_BYTES];
volatile int g_draftNLines = 0;

// 录音倒计时
unsigned long g_recStart = 0;
unsigned long g_recMaxMs = 15000;

// 录音态嘴部开合（主机按音量驱动）
volatile int g_mouthOpen = 0;  // 0..100

// 屏幕触摸分区
struct TapRegion {
  const char* name;
  int x, y, w, h;
};

// ============ 录音状态（前置声明）============
// Arduino 只前置函数原型、不前置变量声明，而这些变量会被靠前的
// applyLocalAction() 使用，所以必须定义在文件顶部。
extern int16_t* audioBuffer;
extern uint8_t* wavBuffer;
volatile bool g_recCapturing = false;
volatile uint32_t g_recRecorded = 0;
/** 已提交但还没落地的采样数。Mic_Class 不能密集提交，靠它等一段采完。 */
volatile uint32_t g_recPending = 0;
uint32_t g_recMaxSamples = 0;
unsigned long g_recCaptureStart = 0;
bool g_recUseVad = false;
int g_recSilenceChunks = 0;
bool g_recSpeechDetected = false;
const int REC_CHUNK = 1600;

// 点击按钮的视觉反馈（同样须前置，绘制代码要用）
// 记录"这个闪烁属于哪个 UI 模式"，跨状态时不沿用旧坐标，避免切页后
// 旧按钮位置仍然高亮。
volatile bool g_tapFlash = false;
volatile int g_tapFlashX = 0, g_tapFlashY = 0, g_tapFlashW = 0, g_tapFlashH = 0;
unsigned long g_tapFlashAt = 0;
volatile int g_tapFlashMode = -1;

// "已发送"提示：点发送后显示约 900ms，再回待机
volatile bool g_sentToast = false;
unsigned long g_sentToastAt = 0;
const unsigned long SENT_TOAST_MS = 900;

// 触摸判定统计（GET /screen 暴露，长期保留）
//
// 屏幕"点了没反应"是最难现场复现的一类问题，靠猜改代码只会越改越乱。
// 这几个计数器把一次点击的每一步都摊开：看见按下没有、落在按钮上没有、
// 是不是因为太短被过滤、有没有走兜底路径。下次再遇到触摸异常，
// 先看这里就能直接定位到哪一环断了。
//
// 主循环间隔也一并暴露：触摸是按帧采样的，循环被卡住时点击会整个丢失。
unsigned long g_loopLastMs = 0;   // 上一轮 loop 耗时
unsigned long g_loopMaxMs = 0;    // 启动以来的最大耗时
unsigned long g_loopAt = 0;
unsigned long g_loopCount = 0;    // 累计轮数

volatile unsigned long g_tapDowns = 0;     // 见到按下的次数
volatile unsigned long g_tapHits = 0;      // 落在按钮上的次数
volatile unsigned long g_tapMiss = 0;      // 未命中按钮的次数
volatile unsigned long g_tapShort = 0;     // 太短被过滤的次数
volatile int g_lastHeldMs = 0;             // 最近一次按下时长

// 电量显示
//
// 屏幕角落画一个小电池 + 百分比数字，让人一眼知道还能用多久。
// 读电压是 I2C 操作，不能每帧做，所以每 10 秒采一次缓存起来，
// 绘制时只读缓存值。
//
// 电池充放电曲线不是线性的：4.2V→满、3.3V→空，但中间段
// 4.0V 其实还有七成电，直接线性插值会低估。用分段表更接近真实。
int g_battPercent = -1;          // -1 表示还没读到
bool g_battCharging = false;
unsigned long g_battAt = 0;
const unsigned long BATT_POLL_MS = 10000;

// 等待态（表情 + 文字气泡），两者共用 Doubt 表情、只换文字：
//   g_waitingAsr   点「说完了」后 → 「识别中...」
//   g_waitingAgent 点「Agent」后  → 「思考中...」
volatile bool g_waitingAsr = false;
unsigned long g_waitingAsrAt = 0;
const unsigned long WAITING_ASR_MAX_MS = 30000;
volatile bool g_waitingAgent = false;
unsigned long g_waitingAgentAt = 0;
const unsigned long WAITING_AGENT_MAX_MS = 60000;

// 草稿来源：0=agent 生成，1=学生重录（重录后整段替换）
volatile int g_draftSource = 0;

// UTF-8 line breaking: CJK (3 bytes) = 16px, ASCII = 8px, max line width 292px
static void buildSubtitle(const String &text) {  g_subNLines = 0;
  memset(g_subLineChars, 0, sizeof(g_subLineChars));
  int li = 0, lineW = 0, lineLen = 0, total = 0;
  bool full = false;
  for (unsigned int i = 0; i + 1 <= text.length() && !full;) {
    uint8_t c = text[i];
    int clen = (c < 0x80) ? 1 : (c < 0xE0) ? 2 : (c < 0xF0) ? 3 : 4;
    if (i + clen > text.length()) break;
    int cw = (clen == 1) ? 8 : 16;
    if (lineW + cw > 292 || lineLen + clen > 60) {
      g_subLines[li][lineLen] = '\0';
      if (++li >= SUB_MAX_LINES) { full = true; break; }
      lineW = 0; lineLen = 0;
    }
    for (int k = 0; k < clen; k++) g_subLines[li][lineLen++] = text[i + k];
    g_subLineChars[li]++;
    total++;
    lineW += cw;
    i += clen;
  }
  if (!full) {
    g_subLines[li][lineLen] = '\0';
    li++;
  }
  g_subTotalChars = total;
  g_subNLines = (total > 0) ? li : 0;
}

// Bottom subtitle bar: 2 lines per page, auto-paging synced to speech duration
static void drawSubtitle(M5Canvas *spi, uint16_t fg) {
  int nLines = g_subNLines;
  if (nLines <= 0) return;
  int nPages = (nLines + 1) / 2;

  int page = nPages - 1;
  unsigned long durMs = g_speechDurMs > 0 ? g_speechDurMs : (unsigned long)g_subTotalChars * 250;
  unsigned long elapsed = millis() - g_speechStart;
  unsigned long acc = 0;
  for (int p = 0; p < nPages; p++) {
    int pc = g_subLineChars[p * 2] + (p * 2 + 1 < nLines ? g_subLineChars[p * 2 + 1] : 0);
    acc += (unsigned long)pc * durMs / (g_subTotalChars ? g_subTotalChars : 1);
    if (elapsed < acc) { page = p; break; }
  }

  spi->fillRoundRect(6, 168, 308, 66, 10, 0);
  spi->drawRoundRect(6, 168, 308, 66, 10, fg);
  spi->drawRoundRect(7, 169, 306, 64, 9, fg);
  spi->setFont(&fonts::efontCN_16);
  spi->setTextSize(1);
  spi->setTextColor(fg);
  spi->setTextDatum(TL_DATUM);
  bool hasL2 = (page * 2 + 1 < nLines);
  if (!hasL2) {
    spi->drawString(g_subLines[page * 2], 14, 192);
  } else {
    spi->drawString(g_subLines[page * 2], 14, 178);
    spi->drawString(g_subLines[page * 2 + 1], 14, 202);
  }
  if (nPages > 1) {
    for (int p = 0; p < nPages && p < 8; p++) {
      int dx = 302 - (nPages - 1 - p) * 10;
      if (p == page) spi->fillCircle(dx, 227, 2, fg);
      else spi->drawCircle(dx, 227, 2, fg);
    }
  }
  spi->setFont(&fonts::Font0);
}

// ============ 草稿折行与渲染 ============
// 草稿模式：表情完全让位，文字占满上半屏（6 行），底部两按钮。
// 折行规则与 buildSubtitle 一致（CJK 16px / ASCII 8px），但行宽不同：
// 草稿可用宽度 296px，即每行约 18 个汉字。

static void buildDraft(const String &text) {
  g_draftNLines = 0;
  int li = 0, lineW = 0, lineLen = 0;
  const int maxW = 296;
  for (unsigned int i = 0; i < text.length() && li < DRAFT_MAX_LINES;) {
    uint8_t c = text[i];
    int clen = (c < 0x80) ? 1 : (c < 0xE0) ? 2 : (c < 0xF0) ? 3 : 4;
    if (i + clen > text.length()) break;
    int cw = (clen == 1) ? 8 : 16;
    // 显式换行符：直接断行
    if (c == '\n') {
      g_draftLines[li][lineLen] = '\0';
      li++; lineW = 0; lineLen = 0; i++;
      continue;
    }
    if (lineW + cw > maxW || lineLen + clen >= DRAFT_LINE_BYTES - 1) {
      g_draftLines[li][lineLen] = '\0';
      if (++li >= DRAFT_MAX_LINES) break;
      lineW = 0; lineLen = 0;
    }
    for (int k = 0; k < clen; k++) g_draftLines[li][lineLen++] = text[i + k];
    lineW += cw;
    i += clen;
  }
  if (li < DRAFT_MAX_LINES && lineLen > 0) {
    g_draftLines[li][lineLen] = '\0';
    li++;
  }
  g_draftNLines = li;
}

// 底部按钮：圆角矩形 + 居中文字
static void drawButton(M5Canvas *spi, int x, int y, int w, int h,
                       const char *label, uint16_t fg, uint16_t bg) {
  spi->fillRoundRect(x, y, w, h, 8, bg);
  spi->drawRoundRect(x, y, w, h, 8, fg);
  spi->drawRoundRect(x + 1, y + 1, w - 2, h - 2, 7, fg);
  spi->setFont(&fonts::efontCN_16);
  spi->setTextSize(1);
  spi->setTextColor(fg);
  spi->setTextDatum(MC_DATUM);
  spi->drawString(label, x + w / 2, y + h / 2);
  spi->setFont(&fonts::Font0);
}

// ============ 电量显示 ============

// 单节锂电电压 → 百分比（分段线性）。
// 航模/手机的经验值：4.20 满、3.90 约六成、3.70 约三成、3.50 快没电、3.30 空。
static int voltageToPercent(float v) {
  if (v >= 4.16f) return 100;
  if (v <= 3.30f) return 0;
  static const float VT[] = { 4.16f, 4.06f, 3.98f, 3.92f, 3.87f, 3.82f, 3.79f, 3.77f, 3.74f, 3.68f, 3.45f, 3.30f };
  static const int   PT[] = {  100,    90,    80,    70,    60,    50,    40,    30,    20,    10,     5,     0 };
  const int N = sizeof(PT) / sizeof(int);
  for (int i = 0; i < N - 1; i++) {
    if (v <= VT[i] && v > VT[i + 1]) {
      float t = (v - VT[i + 1]) / (VT[i] - VT[i + 1]);
      return PT[i + 1] + (int)((PT[i] - PT[i + 1]) * t + 0.5f);
    }
  }
  return 0;
}

// 采样电量（每 10 秒一次，避免频繁 I2C）
static void pollBattery() {
  if (g_battAt != 0 && millis() - g_battAt < BATT_POLL_MS) return;
  g_battAt = millis();
  float v = M5StackChan.getBatteryVoltage();
  g_battPercent = voltageToPercent(v);
  // 充电判定：插着 USB 时电流为正且较大。这里只看电压是否在回升，
  // 更可靠的判据需要电流，但 CoreS3 的电流读数噪声大，用电压更稳。
  g_battCharging = (v >= 4.15f);
}

// 画电量：小电池图标 + 百分比数字，整体约 40x10 像素。
//
// 放在屏幕角落，不占按钮也不挡脸。x,y 是整体左上角。
// 低于 20% 时用反色（实心块）提醒，低于 10% 变红闪。
static void drawBattery(M5Canvas *spi, int x, int y, uint16_t fg, uint16_t bg) {
  if (g_battPercent < 0) return;   // 还没读到，不画

  const int IW = 18, IH = 9;       // 电池本体
  int pct = g_battPercent;
  if (pct > 100) pct = 100;
  if (pct < 0) pct = 0;

  // 低电警告：10% 以下每秒闪一次（用 millis 取反，不用额外定时器）
  bool blink = (pct <= 10) && ((millis() / 500) % 2 == 0);
  uint16_t col = blink ? TFT_RED : fg;

  // 外壳 + 正极头
  spi->drawRect(x, y, IW, IH, col);
  spi->fillRect(x + IW, y + 2, 2, IH - 4, col);

  // 内部填充：可用宽 14px（左右各留 2px）
  int inner = 14;
  int fillW = (int)(inner * pct / 100.0f + 0.5f);
  if (pct > 0 && fillW == 0) fillW = 1;   // 哪怕 1% 也看得见
  if (fillW > 0) spi->fillRect(x + 2, y + 2, fillW, IH - 4, col);

  // 百分比数字：8px 字体，紧跟在图标右侧
  spi->setFont(&fonts::Font0);
  spi->setTextSize(1);
  spi->setTextColor(col);
  spi->setTextDatum(TL_DATUM);
  spi->drawString(String(pct), x + IW + 5, y + 1);
  spi->setTextColor(fg);
}

// 草稿态静态层：清屏 + 文字 + 按钮
// 用 fillRect 清上半屏而非 fillScreen：按钮区域由 drawButton 自己铺底，
// 这样每帧全量重绘也不会闪烁（整屏 fillScreen 会与表情的局部刷新打架）。
static void drawDraftScreen(M5Canvas *spi, uint16_t fg, uint16_t bg) {
  spi->fillRect(0, 0, 320, 176, bg);
  spi->setFont(&fonts::efontCN_16);
  spi->setTextSize(1);
  spi->setTextColor(fg);
  spi->setTextDatum(TL_DATUM);
  for (int i = 0; i < g_draftNLines; i++) {
    spi->drawString(g_draftLines[i], 12, 8 + i * 26);
  }
  drawButton(spi, 20, 180, 130, 40, "语音输入", fg, bg);
  drawButton(spi, 170, 180, 130, 40, "发送", bg, fg);

  // 「已发送」提示：覆盖草稿区，给明确反馈
  if (g_sentToast) {
    spi->fillRect(0, 0, 320, 176, bg);
    spi->setFont(&fonts::efontCN_16);
    spi->setTextSize(1);
    spi->setTextColor(fg);
    spi->setTextDatum(MC_DATUM);
    spi->drawString("已发送", 160, 88);
    spi->setTextDatum(TL_DATUM);
  }

  spi->setFont(&fonts::Font0);
}

// 录音态顶部计时条
static void drawRecordingTimer(M5Canvas *spi, uint16_t fg, uint16_t bg) {
  unsigned long elapsed = millis() - g_recStart;
  if (elapsed > g_recMaxMs) elapsed = g_recMaxMs;
  int secLeft = (int)((g_recMaxMs - elapsed + 999) / 1000);

  // 顶部从上到下依次是：读秒 + 电量(同一行) → 进度条。
  //
  // 电量固定在左上角 (6,3)，读秒居中在 x=160，两者水平方向不重叠，
  // 所以可以并排放在同一高度，把整块 UI 压到最上面。
  // 进度条从 x=12 起，会和电量(x=6~46)水平重叠，因此它的 y 必须
  // 让过电量底边(12)，这里取 22。

  // 剩余秒数：与电量同一行，居中（10 秒内变红提示）
  spi->setFont(&fonts::efontCN_16);
  spi->setTextSize(1);
  spi->setTextColor(secLeft <= 5 ? TFT_RED : fg);
  spi->setTextDatum(TC_DATUM);
  spi->drawString(String(secLeft) + "s", 160, 4);

  // 进度条：起点和宽度保持原样，只下移让开电量
  const int BAR_X = 12;
  const int BAR_W = 296;
  const int BAR_Y = 22;
  int barW = (int)((float)BAR_W * elapsed / (float)g_recMaxMs);
  spi->fillRoundRect(BAR_X, BAR_Y, BAR_W, 8, 4, bg);
  spi->drawRoundRect(BAR_X, BAR_Y, BAR_W, 8, 4, fg);
  if (barW > 0) spi->fillRoundRect(BAR_X, BAR_Y, barW, 8, 4, fg);

  // 停止按钮：与 REGIONS_RECORDING 的 (60,185,200,40) 严格对齐。
  // 之前只定义了触摸区却没画按钮，用户根本不知道能点哪里。
  drawButton(spi, 60, 185, 200, 40, "说完了", fg, bg);

  spi->setFont(&fonts::Font0);
  spi->setTextColor(fg);
  spi->setTextDatum(TL_DATUM);
}

// 等待态：表情 + 底部文字（无边框）。
// 「识别中」和「思考中」共用同一表情（Doubt 歪头，最像"在想事情"），只换文字。
// 表情由 applyLocalAction 设为 Doubt；这里只画底部文字，不遮挡脸。
static void drawWaitingBubble(M5Canvas *spi, const char *label,
                              unsigned long startedAt, uint16_t fg, uint16_t bg) {
  // 文字直接写在底部，无边框
  int phase = (millis() - startedAt) / 400 % 4;
  String dots = "";
  for (int i = 0; i < phase; i++) dots += ".";

  spi->setFont(&fonts::efontCN_16);
  spi->setTextSize(1);
  spi->setTextColor(fg);
  spi->setTextDatum(MC_DATUM);
  spi->drawString(String(label) + dots, 160, 202);
  spi->setTextDatum(TL_DATUM);
  spi->setFont(&fonts::Font0);
}

// "识别中"：点「说完了」后显示，等主机取走 WAV 并推回文字
static void drawWaitingAsr(M5Canvas *spi, uint16_t fg, uint16_t bg) {
  drawWaitingBubble(spi, "识别中", g_waitingAsrAt, fg, bg);
}

// "思考中"：点「Agent」后显示，等主机生成草稿
static void drawWaitingAgent(M5Canvas *spi, uint16_t fg, uint16_t bg) {
  drawWaitingBubble(spi, "思考中", g_waitingAgentAt, fg, bg);
}

// Manga-style anger mark
static void drawAngerMark(M5Canvas *spi, int ax, int ay, uint16_t col) {
  for (int dx = -1; dx <= 1; dx += 2) {
    for (int dy = -1; dy <= 1; dy += 2) {
      int ex = ax + dx * 9, ey = ay + dy * 9;
      spi->drawLine(ex, ey, ex - dx * 7, ey, col);
      spi->drawLine(ex, ey + dy, ex - dx * 7, ey + dy, col);
      spi->drawLine(ex, ey, ex, ey - dy * 7, col);
      spi->drawLine(ex + dx, ey, ex + dx, ey - dy * 7, col);
    }
  }
}

class CustomEye final : public Drawable {
  bool isLeft;
 public:
  CustomEye(bool isLeft) : isLeft(isLeft) {}
  void draw(M5Canvas *spi, BoundingRect rect, DrawContext *ctx) override {
    // 草稿态：脸完全让位，由 CustomBrow 的右眉实例独占绘制文字
    if (g_uiMode == UI_DRAFT) return;
    uint32_t cx = rect.getCenterX();
    uint32_t cy = rect.getCenterY();
    Expression exp = ctx->getExpression();
    Gaze g = isLeft ? ctx->getLeftGaze() : ctx->getRightGaze();
    float openRatio = isLeft ? ctx->getLeftEyeOpenRatio() : ctx->getRightEyeOpenRatio();
    int ox = g.getHorizontal() * 3;
    int oy = g.getVertical() * 3;
    uint16_t col = ctx->getColorDepth() == 1 ? 1 : ctx->getColorPalette()->get(COLOR_PRIMARY);

    bool customActive = (exp == Expression::Neutral) && g_customExpr.length() > 0;

    // Love: heart eyes + blush lines
    if (customActive && g_customExpr == "love") {
      spi->fillCircle(cx - 8, cy - 5, 10, col);
      spi->fillCircle(cx + 8, cy - 5, 10, col);
      spi->fillTriangle(cx - 17, cy - 2, cx + 17, cy - 2, cx, cy + 17, col);
      for (int i = 0; i < 3; i++) {
        int bx = cx - 10 + i * 7;
        spi->drawLine(bx, cy + 27, bx + 5, cy + 21, col);
        spi->drawLine(bx + 1, cy + 27, bx + 6, cy + 21, col);
      }
      return;
    }

    // Eyeroll: eye socket + pupil at top
    if (customActive && g_customExpr == "eyeroll") {
      int w = 36, h = 18;
      int x = cx - w / 2, y = cy - h / 2;
      spi->drawRect(x, y, w, h, col);
      spi->drawRect(x + 1, y + 1, w - 2, h - 2, col);
      spi->fillRect(cx - 5, y + 2, 10, 6, col);
      return;
    }

    // Happy: ^^ eyes
    if (exp == Expression::Happy && openRatio > 0.4f) {
      for (int i = 0; i < 3; i++) {
        spi->drawLine(cx + ox - 11, cy + oy + 5 + i, cx + ox, cy + oy - 6 + i, col);
        spi->drawLine(cx + ox, cy + oy - 6 + i, cx + ox + 11, cy + oy + 5 + i, col);
      }
      return;
    }

    int w = 28;
    int hBase = (exp == Expression::Angry) ? 7 : 10;
    // 录音「专注」表情：眼睛明显睁大（10 → 18，接近翻倍才看得清）
    if (g_uiMode == UI_RECORDING && !g_waitingAsr) hBase = 18;
    int h = max(2, (int)(hBase * openRatio));
    if (exp == Expression::Sleepy) h = 3;
    if (exp == Expression::Doubt) oy += isLeft ? -3 : 2;
    int x = cx + ox - w / 2;
    int y = cy + oy - h / 2;
    spi->fillRect(x, y, w, h, col);
  }
};

class CustomMouth final : public Drawable {
 public:
  CustomMouth() {}
  void draw(M5Canvas *spi, BoundingRect rect, DrawContext *ctx) override {
    // 草稿态：脸完全让位
    if (g_uiMode == UI_DRAFT) return;
    uint16_t col = ctx->getColorDepth() == 1 ? 1 : ctx->getColorPalette()->get(COLOR_PRIMARY);
    Expression exp = ctx->getExpression();
    float breath = min(1.0f, ctx->getBreath());
    float openRatio = ctx->getMouthOpenRatio();
    int cx = rect.getLeft();
    int cy = rect.getTop() + (int)(breath * 2);

    // Lip sync: open mouth rectangle during speech
    // 原实现最大 8px，肉眼几乎看不出张合；改为 20px 并降低触发门限。
    if (openRatio > 0.05f) {
      int h = max(3, (int)(20 * openRatio));
      spi->fillRoundRect(cx - 14, cy - h / 2, 28, h, min(h / 2, 8), col);
      return;
    }

    // 录音「专注」表情：嘴略张成小椭圆，像在等对方说话。
    // 必须在 lip sync 之后，否则会盖住嘴部音量反馈。
    if (g_uiMode == UI_RECORDING && !g_waitingAsr) {
      spi->fillEllipse(cx, cy, 7, 5, col);
      return;
    }

    bool customActive = (exp == Expression::Neutral) && g_customExpr.length() > 0;

    if (customActive && g_customExpr == "love") {
      spi->fillArc(cx, cy - 19, 23, 25, 60, 120, col);
      return;
    }
    if (exp == Expression::Happy) {
      spi->fillArc(cx, cy - 28, 34, 36, 53, 127, col);
      return;
    }
    if (exp == Expression::Sad) {
      spi->fillArc(cx, cy + 28, 34, 36, 233, 307, col);
      return;
    }
    if (exp == Expression::Sleepy) {
      spi->fillEllipse(cx, cy, 6, 8, col);
      return;
    }

    int w = (exp == Expression::Doubt) ? 16 : 42;
    spi->fillRect(cx - w / 2, cy - 1, w, 2, col);
  }
};

class CustomBrow final : public Drawable {
  bool isLeft;
 public:
  CustomBrow(bool isLeft) : isLeft(isLeft) {}
  void draw(M5Canvas *spi, BoundingRect rect, DrawContext *ctx) override {
    Expression exp = ctx->getExpression();
    uint16_t col = ctx->getColorDepth() == 1 ? 1 : ctx->getColorPalette()->get(COLOR_PRIMARY);

    // 草稿态：表情完全让位。
    // 右眉实例独占绘制草稿层（必须先画，避免被其他部件覆盖），左眉直接跳过。
    if (g_uiMode == UI_DRAFT) {
      if (isLeft) return;
      drawDraftScreen(spi, col, ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
      return;
    }

    // Subtitle bar (drawn once by right brow instance)
    if (!isLeft && g_subNLines > 0) {
      drawSubtitle(spi, col);
    }

    // ── 三态 UI 叠加层（由右眉实例绘制，每帧一次） ──
    if (!isLeft) {
      if (g_uiMode == UI_RECORDING) {
        if (g_waitingAsr) {
          drawWaitingAsr(spi, col, ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
        } else {
          drawRecordingTimer(spi, col, ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
        }
      } else if (g_uiMode == UI_IDLE && g_waitingAgent) {
        // 思考中：底部提示替代按钮，让用户明确知道点到了
        drawWaitingAgent(spi, col, ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
      } else {
        // 待机态：底部两个按钮
        if (!g_joined) {
          drawButton(spi, 88, 178, 144, 37, "接入", col,
                     ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
        } else {
        drawButton(spi, 12, 178, 144, 37, "语音输入", col,
                   ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
        drawButton(spi, 164, 178, 144, 37, "智能体代笔", col,
                   ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
        }
      }

      // 点击反馈：150ms 内反色覆盖被点中的按钮。
      // 关键：只在闪烁所属的 UI 状态与当前状态一致时才画，
      // 否则切页后会用旧坐标在错的位置画出高亮块。
      bool flashValid = g_tapFlash
                        && (g_tapFlashMode == (int)g_uiMode)
                        && (millis() - g_tapFlashAt < 150);
      if (flashValid) {
        spi->fillRoundRect(g_tapFlashX, g_tapFlashY, g_tapFlashW, g_tapFlashH,
                           8, col);
      } else if (g_tapFlash) {
        g_tapFlash = false;
      }

      // 电量：所有状态尽量固定在同一位置，避免切页时数字跳动。
      //
      // 屏幕 320x240 各角落的实际占用：
      //   待机      按钮 y=178~215，四个角都空
      //   录音      进度条 (12,10,296,8) 横贯顶部，按钮 y=185~225
      //   识别/思考 底部文字 y≈202
      //   草稿      6 行文字占满 y=8~164，翻页按钮 (240,0,80,32)
      //
      // 结论：只有**左上角 (4,3)** 在待机/识别中/思考中三种状态完全空闲。
      // 录音态的进度条从 x=12 起，所以录音态把进度条起始点让开电量，
      // 从 x=52 开始画——barW 按同样的总宽等比缩放，视觉上一致。
      // 草稿态文字从 (12,8) 起，左上角被首行吃掉，改画到右上角
      // （翻页按钮在 240~320，电量 40px 宽会撞上，因此压到 4~44 之外...
      //  实际翻页按钮左边界 240，电量放 (196,3) 到 (236,13) 刚好不撞）。
      if (g_uiMode == UI_DRAFT) {
        // 草稿态：右上角翻页按钮左边，196~236 之间的空地
        drawBattery(spi, 198, 3, col, ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
      } else {
        // 其他状态：左上角固定位置
        drawBattery(spi, 6, 3, col, ctx->getColorDepth() == 1 ? 0 : TFT_BLACK);
      }
    }

    // Decorations (drawn once by right brow)
    if (!isLeft) {
      if (exp == Expression::Angry) drawAngerMark(spi, 272, 52, col);
      if (exp == Expression::Sleepy) {
        spi->setTextColor(col);
        spi->setTextSize(3); spi->drawString("Z", 264, 32);
        spi->setTextSize(2); spi->drawString("z", 250, 58);
        spi->setTextSize(1); spi->drawString("z", 240, 76);
        spi->setTextSize(1);
      }
      if (exp == Expression::Doubt) {
        spi->setTextColor(col);
        spi->setTextSize(3); spi->drawString("?", 262, 36);
        spi->setTextSize(1);
      }
      // 录音「专注」：右眼外侧画声波弧线，表示"正在听"。
      // 高度取眼睛(103)与嘴(163)之间，即 y=133，看起来像从耳朵那里发出来。
      if (g_uiMode == UI_RECORDING && !g_waitingAsr) {
        int earX = 278;
        int earY = 133;
        for (int i = 0; i < 3; i++) {
          int r = 10 + i * 9;
          spi->drawArc(earX, earY, r, r + 3, 300, 60, col);
        }
      }
    }

    // 录音「专注」表情：眉毛平直微挑（内侧略上扬），是最强的"在认真听"信号。
    // 注意：这段必须写在下面 Neutral 提前 return 之前，否则永远执行不到。
    if (g_uiMode == UI_RECORDING && !g_waitingAsr && exp == Expression::Neutral) {
      int ccx = rect.getCenterX();
      int ccy = rect.getCenterY() + 6;  // 眉毛在眼睛上方
      int bwx = 36;
      int tilt = 3;                     // 内侧略上扬
      int lx0 = ccx - bwx / 2, lx1 = ccx + bwx / 2;
      int ly0, ly1;
      if (isLeft) { ly0 = ccy + tilt; ly1 = ccy - tilt; }
      else        { ly0 = ccy - tilt; ly1 = ccy + tilt; }
      spi->drawLine(lx0, ly0, lx1, ly1, col);
      spi->drawLine(lx0, ly0 + 1, lx1, ly1 + 1, col);
      return;
    }

    if (exp == Expression::Neutral || exp == Expression::Happy || exp == Expression::Sleepy) return;
    int cx = rect.getCenterX();
    int cy = rect.getCenterY();
    int bw = 36;
    int innerTilt = 0;
    if (exp == Expression::Angry) {
      innerTilt = 10;
      cy += 4;
    }
    if (exp == Expression::Sad)    innerTilt = -8;
    if (exp == Expression::Doubt) {
      if (isLeft) { innerTilt = -6; cy -= 5; }
      else        { cy += 3; }
    }
    if (exp == Expression::Happy)  innerTilt = -5;
    int x0 = cx - bw / 2;
    int x1 = cx + bw / 2;
    int y0, y1;
    if (isLeft) {
      y0 = cy - innerTilt;
      y1 = cy + innerTilt;
    } else {
      y0 = cy + innerTilt;
      y1 = cy - innerTilt;
    }
    spi->drawLine(x0, y0, x1, y1, col);
    spi->drawLine(x0, y0 + 1, x1, y1 + 1, col);
  }
};

// StackChan camera pins (GC0308)
#define CAM_PIN_SIOD  12
#define CAM_PIN_SIOC  11
#define CAM_PIN_XCLK  -1
#define CAM_PIN_VSYNC 46
#define CAM_PIN_HREF  38
#define CAM_PIN_PCLK  45
#define CAM_PIN_D0    39
#define CAM_PIN_D1    40
#define CAM_PIN_D2    41
#define CAM_PIN_D3    42
#define CAM_PIN_D4    15
#define CAM_PIN_D5    16
#define CAM_PIN_D6    48
#define CAM_PIN_D7    47

WebServer server(80);
Avatar avatar;

// ============ State ============

String currentExprName = "neutral";
Expression baseExpr = Expression::Neutral;
unsigned long touchExprTime = 0;
bool touchExprActive = false;

unsigned long httpExprTime = 0;
bool httpExprActive = false;

// 双击检测
unsigned long lastValidTap = 0;
const unsigned long DOUBLE_TAP_WINDOW = 800;

// Shake detection (BMI270 accelerometer)
bool imuReady = false;
float prevAccelMag = 1.0f;
int shakeCount = 0;
unsigned long lastShakeCheck = 0;
unsigned long lastShakeReaction = 0;
const unsigned long SHAKE_COOLDOWN = 5000;
const float SHAKE_THRESHOLD = 0.8f;

// ============ Audio ============

static const int RECORD_SAMPLE_RATE = 16000;
static const int RECORD_CHANNELS = 1;
static const int RECORD_BITS = 16;
bool micActive = false;
bool speakerActive = false;
uint8_t* g_playBuf = nullptr;

// ============ Lip Sync ============
bool g_lipSyncActive = false;
int16_t* g_lipData = nullptr;
uint32_t g_lipSamples = 0;
uint32_t g_lipRate = 16000;
unsigned long g_lipStart = 0;
unsigned long g_lipLastUpdate = 0;
const float LIP_RMS_SCALE = 1800.0f;

// 等待类循环一律带上限。
//
// 这两处都在 HTTP 处理路径上（/volume、/speech 都会调到）。
// 无界等待会让主循环长时间不回，lwIP 的 TCP 重传队列跟着错乱，
// 实测崩在 tcp_free_acked_segments（Guru Meditation / LoadProhibited）。
// 上限给 1.5 秒，正常情况早就完成了。
void startMic() {
  if (speakerActive) {
    uint32_t t0 = millis();
    while (M5.Speaker.isPlaying() && millis() - t0 < 1500) { delay(1); }
    M5.Speaker.end();
    speakerActive = false;
  }
  if (!micActive) {
    M5.Mic.begin();
    micActive = true;
  }
}

void startSpeaker() {
  if (micActive) {
    uint32_t t0 = millis();
    while (M5.Mic.isRecording() && millis() - t0 < 1500) { delay(1); }
    M5.Mic.end();
    micActive = false;
  }
  if (!speakerActive) {
    M5.Speaker.begin();
    M5.Speaker.setVolume(255);
    M5.Speaker.setChannelVolume(0, 255);
    speakerActive = true;
  }
}

void writeWavHeader(uint8_t* buf, uint32_t dataLen) {
  uint32_t fileSize = 36 + dataLen;
  buf[0]='R'; buf[1]='I'; buf[2]='F'; buf[3]='F';
  memcpy(buf+4, &fileSize, 4);
  buf[8]='W'; buf[9]='A'; buf[10]='V'; buf[11]='E';
  buf[12]='f'; buf[13]='m'; buf[14]='t'; buf[15]=' ';
  uint32_t fmtSize = 16;     memcpy(buf+16, &fmtSize, 4);
  uint16_t audioFmt = 1;     memcpy(buf+20, &audioFmt, 2);
  uint16_t channels = RECORD_CHANNELS; memcpy(buf+22, &channels, 2);
  uint32_t srate = RECORD_SAMPLE_RATE; memcpy(buf+24, &srate, 4);
  uint32_t byteRate = RECORD_SAMPLE_RATE * RECORD_CHANNELS * (RECORD_BITS/8);
  memcpy(buf+28, &byteRate, 4);
  uint16_t blockAlign = RECORD_CHANNELS * (RECORD_BITS/8);
  memcpy(buf+32, &blockAlign, 2);
  uint16_t bps = RECORD_BITS; memcpy(buf+34, &bps, 2);
  buf[36]='d'; buf[37]='a'; buf[38]='t'; buf[39]='a';
  memcpy(buf+40, &dataLen, 4);
}

// ============ Touch Callback ============
//
// 事件上报改成**异步**：调用方只入队、立即返回，真正发 HTTP 的是
// 独立任务。原因是同步发送会把主循环卡住几百毫秒——
//
//   client.connect(host, port, 800)  最坏阻塞 800ms
//   client.stop()                     还要等 TCP 收尾
//
// 触摸是边沿事件（wasPressed / wasReleased），按下和抬起之间如果整个
// 落进这段空档，固件就完全看不见这一下。实测第二台 RSSI -69dBm 时
// 主循环最长卡 649ms，表现就是"点了没反应，得再点一次"。
//
// 队列长度取 16：一次性连点也不会溢出；真溢出了丢最旧的，不让点击堆积
// 到用户已经换页面了才发出去。

const int TOUCH_PORT = 7070;
const int VOICE_PORT = 7072;

struct TouchEvent {
  int port;
  char type[24];
  int x;
  int y;
  int mode;
};

static QueueHandle_t g_eventQ = nullptr;
static TaskHandle_t g_eventTask = nullptr;

// 真正干活的地方：在独立任务里跑，阻塞也只影响自己
static void eventSenderTask(void *arg) {
  (void)arg;
  TouchEvent ev;
  for (;;) {
    if (xQueueReceive(g_eventQ, &ev, portMAX_DELAY) != pdTRUE) continue;
    if (WiFi.status() != WL_CONNECTED) continue;  // 没网就算了，不重试

    WiFiClient client;
    // 超时压到 400ms：这是后台任务，卡住也不影响点击，但别让队列积压
    if (!client.connect(CALLBACK_HOST, ev.port, 400)) continue;

    String body;
    if (ev.x >= 0) {
      body = String("{\"event\":\"touch\",\"type\":\"") + ev.type +
             "\",\"x\":" + String(ev.x) + ",\"y\":" + String(ev.y) +
             ",\"mode\":" + String(ev.mode) + "}";
    } else {
      // 不带坐标的事件（头顶触摸、摇晃），保持原来的格式
      body = String("{\"event\":\"touch\",\"type\":\"") + ev.type + "\"}";
    }

    client.println("POST /touch HTTP/1.1");
    client.printf("Host: %s\r\n", CALLBACK_HOST);
    client.println("Content-Type: application/json");
    client.printf("Content-Length: %d\r\n", body.length());
    client.println();
    client.print(body);
    client.stop();
  }
}

// 启动发送任务（setup 里调一次）
static void startEventSender() {
  if (g_eventTask) return;
  g_eventQ = xQueueCreate(16, sizeof(TouchEvent));
  if (!g_eventQ) return;
  // 栈 4096：String 拼接和 WiFiClient 需要空间
  xTaskCreate(eventSenderTask, "evtSend", 4096, nullptr, 1, &g_eventTask);
}

// 入队。永不阻塞：队列满了就丢最旧的，保证这次点击一定能进去。
static void enqueueEvent(const char *type, int port, int x, int y, int mode) {
  if (!g_eventQ) return;
  TouchEvent ev;
  ev.port = port;
  ev.x = x;
  ev.y = y;
  ev.mode = mode;
  strncpy(ev.type, type, sizeof(ev.type) - 1);
  ev.type[sizeof(ev.type) - 1] = '\0';

  if (xQueueSend(g_eventQ, &ev, 0) != pdTRUE) {
    // 满了：扔掉最旧的一条再塞
    TouchEvent drop;
    xQueueReceive(g_eventQ, &drop, 0);
    xQueueSend(g_eventQ, &ev, 0);
  }
}

void notifyCallback(const char* type, int port) {
  enqueueEvent(type, port, -1, -1, -1);
}

// ============ 屏幕触摸分区 ============
// 坐标与 src/devices/protocol.ts 的 TAP_REGIONS 必须一致，改动时两边同步。
// FT6336 上报像素坐标，原点左上角，屏幕 320×240。
// TapRegion 结构体已在文件顶部定义（Arduino 不前置变量声明）。

// 待机：左=说话，右=叫 agent
static const TapRegion REGIONS_IDLE[] = {
  { "record.start",   12, 178, 144, 37 },
  { "agent.request", 164, 178, 144, 37 },
};
// 录音：整条底部=停止
static const TapRegion REGIONS_RECORDING[] = {
  { "record.end",     60, 185, 200, 40 },
};
// 草稿：左=修改，右=发送，右上角=翻页
// 草稿：左=麦克风（重新录，进录音态），右=发送，右上角=翻页
static const TapRegion REGIONS_DRAFT[] = {
  { "record.start",    20, 180, 130, 40 },
  { "draft.send",     170, 180, 130, 40 },
  { "draft.nextPage", 240,   0,  80, 32 },
};

static bool inRegion(int px, int py, const TapRegion& r) {
  // 外扩 6px 容差：手指点按落点通常比视觉边缘偏一点，
  // 原来严格边界会导致"明明点到了却没反应"。
  const int PAD = 6;
  return px >= r.x - PAD && px < r.x + r.w + PAD &&
         py >= r.y - PAD && py < r.y + r.h + PAD;
}

// 带 payload 的事件上报（触摸点击带坐标，便于主机侧排查）
//
// 只入队，立即返回——发送由 eventSenderTask 在后台做。
// 早先这里同步发 HTTP，最坏阻塞 800ms，把紧接着的点击边沿整个吞掉。
void notifyEvent(const char* type, int port, int px, int py) {
  enqueueEvent(type, port, px, py, (int)g_uiMode);
}

// 按当前 UI 状态解析点击坐标，触发对应分区
// 点击后立刻在本地执行动作（不等主机），再通知主机。
// 开始一次录音采集（15 秒上限）。待机点「录音」和草稿点「重新说」共用。
static void beginCapture() {
  if (g_recCapturing) return;
  if (!audioBuffer || !wavBuffer) return;
  g_recMaxSamples = RECORD_SAMPLE_RATE * 15;
  g_recRecorded = 0;
  g_recSilenceChunks = 0;
  g_recSpeechDetected = false;
  g_recUseVad = false;
  g_recCaptureStart = millis();
  if (!g_joined) M5StackChan.showRgbColor(0, 60, 0);
  startMic();
  g_recCapturing = true;
}

// 若只上报事件、等主机下发命令再切状态，网络一慢用户就觉得"点了没反应"。
// 录音/停止本质是本机动作，应当本地先做。
static void applyLocalAction(const char* name) {
  // 点录音（待机「录音」或草稿「麦克风」都走这条）：直接进录音态。
  // 不区分"首次"还是"重录"——旧草稿怎么处理由主机决定，固件只管录。
  if (strcmp(name, "record.start") == 0) {
    g_draftNLines = 0;
    g_uiMode = UI_RECORDING;
    // 开始录音就是开始录音：任何残留的等待态都必须清掉，
    // 否则绘制逻辑会把录音界面画成"识别中"（见 /ui?mode=idle 那段的说明）。
    g_waitingAsr = false;
    g_waitingAgent = false;
    g_tapFlash = false;   // 换页了，旧按钮的高亮必须立刻消失
    g_recStart = millis();
    g_recMaxMs = 15000;
    g_mouthOpen = 0;
    g_uiDirty = true;
    beginCapture();
  } else if (strcmp(name, "record.end") == 0) {
    // 点「说完了」：停止采集，切到「识别中...」等待态。
    // WAV 留在缓冲里，主机用 /record?stop=1 取走。
    g_tapFlash = false;   // 「说完了」按钮要让位给等待态文字
    g_recCapturing = false;
    if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);
    avatar.setMouthOpenRatio(0.0f);
    g_waitingAsr = true;
    g_waitingAsrAt = millis();
    // 等待态统一用 Doubt 表情（歪头，像在想事情）
    avatar.setExpression(Expression::Doubt);
    baseExpr = Expression::Doubt;
    httpExprActive = true;
    httpExprTime = millis();
    g_uiDirty = true;
  } else if (strcmp(name, "agent.request") == 0) {
    // 点「Agent」：进入明确的"思考中"等待态，隐藏按钮。
    // 若只换表情，待机按钮还在，用户会以为"点不动"。
    // 两个等待态互斥：进思考态必须把"识别中"清掉，否则屏幕显示哪一个是
    // 看绘制顺序的运气，会出现"点了 Agent 却显示识别中"。
    g_waitingAsr = false;
    g_tapFlash = false;
    g_draftNLines = 0;
    g_waitingAgent = true;
    g_waitingAgentAt = millis();
    avatar.setExpression(Expression::Doubt);
    baseExpr = Expression::Doubt;
    httpExprActive = true;
    httpExprTime = millis();
    g_uiDirty = true;
  } else if (strcmp(name, "draft.send") == 0) {
    // 确认发送：先显示「已发送」，900ms 后回待机
    g_waitingAsr = false;
    g_waitingAgent = false;
    g_draftNLines = 0;
    g_sentToast = true;
    g_sentToastAt = millis();
    g_uiDirty = true;
  } else {
    g_uiDirty = true;
  }
}

static void handleScreenTap(int px, int py) {
  lastInteraction = millis();
  if (!g_joined) {
    if (px >= 88 && px < 232 && py >= 178 && py < 215) {
      g_joined = true;
      g_uiDirty = true;
      M5StackChan.showRgbColor(0, 60, 0);
      notifyEvent("session.join", VOICE_PORT, px, py);
    }
    return;
  }
  if (g_sentToast || g_waitingAsr || g_waitingAgent) return;
  const TapRegion* table = REGIONS_IDLE;
  int n = sizeof(REGIONS_IDLE) / sizeof(TapRegion);
  if (g_uiMode == UI_RECORDING) {
    table = REGIONS_RECORDING;
    n = sizeof(REGIONS_RECORDING) / sizeof(TapRegion);
  } else if (g_uiMode == UI_DRAFT) {
    table = REGIONS_DRAFT;
    n = sizeof(REGIONS_DRAFT) / sizeof(TapRegion);
  }
  // 点击时先把上一次的闪烁清掉，避免上一次的残留块影响本次绘制
  g_tapFlash = false;
  for (int i = 0; i < n; i++) {
    if (inRegion(px, py, table[i])) {
      // 视觉反馈：闪一下被点的按钮
      g_tapFlashX = table[i].x; g_tapFlashY = table[i].y;
      g_tapFlashW = table[i].w; g_tapFlashH = table[i].h;
      g_tapFlash = true;
      g_tapFlashAt = millis();
      g_tapFlashMode = (int)g_uiMode;   // 记下闪烁属于哪个状态
      g_tapHits++;
      applyLocalAction(table[i].name);
      notifyEvent(table[i].name, VOICE_PORT, px, py);
      return;
    }
  }
  // 未命中任何分区：仅上报原始点击，主机可选择忽略
  g_tapMiss++;
  notifyEvent("screen_tap", VOICE_PORT, px, py);
}

// ============ Camera ============

bool cameraReady = false;
String cameraError = "";

bool initCamera() {
  M5.In_I2C.release();

  camera_config_t config;
  config.pin_pwdn = -1;
  config.pin_reset = -1;
  config.pin_xclk = CAM_PIN_XCLK;
  config.pin_sccb_sda = CAM_PIN_SIOD;
  config.pin_sccb_scl = CAM_PIN_SIOC;
  config.pin_d7 = CAM_PIN_D7;
  config.pin_d6 = CAM_PIN_D6;
  config.pin_d5 = CAM_PIN_D5;
  config.pin_d4 = CAM_PIN_D4;
  config.pin_d3 = CAM_PIN_D3;
  config.pin_d2 = CAM_PIN_D2;
  config.pin_d1 = CAM_PIN_D1;
  config.pin_d0 = CAM_PIN_D0;
  config.pin_vsync = CAM_PIN_VSYNC;
  config.pin_href = CAM_PIN_HREF;
  config.pin_pclk = CAM_PIN_PCLK;
  config.xclk_freq_hz = 20000000;
  config.ledc_timer = LEDC_TIMER_0;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.pixel_format = PIXFORMAT_RGB565;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 0;
  // fb_count=1 + GRAB_WHEN_EMPTY: capture on demand only.
  // With fb_count=2 + GRAB_LATEST the camera DMA streams 24/7 (30fps into
  // PSRAM even when idle), causing sporadic crashes/reboots under periodic
  // /camera polling (e.g. face tracking).
  config.fb_count = 1;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  config.sccb_i2c_port = -1;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    char buf[64];
    snprintf(buf, sizeof(buf), "esp_camera_init error: 0x%x (%s)", err, esp_err_to_name(err));
    cameraError = String(buf);
    return false;
  }
  cameraError = "none";
  return true;
}

// ============ HTTP Handlers ============

void handleRoot() {
  String html = "<html><head><title>StackChan API</title></head><body>";
  html += "<h1>StackChan HTTP API</h1>";
  html += "<h2>Face</h2>";
  html += "<a href='/face?expr=neutral'>Neutral</a> | ";
  html += "<a href='/face?expr=happy'>Happy</a> | ";
  html += "<a href='/face?expr=sad'>Sad</a> | ";
  html += "<a href='/face?expr=angry'>Angry</a> | ";
  html += "<a href='/face?expr=sleepy'>Sleepy</a> | ";
  html += "<a href='/face?expr=doubt'>Doubt</a> | ";
  html += "<a href='/face?expr=love'>Love</a> | ";
  html += "<a href='/face?expr=eyeroll'>Eyeroll</a>";
  html += "<h2>Servo</h2>";
  html += "<a href='/servo?yaw=0&pitch=450'>Center</a> | ";
  html += "<a href='/servo?yaw=600&pitch=450'>Look Left</a> | ";
  html += "<a href='/servo?yaw=-600&pitch=450'>Look Right</a>";
  html += "<h2>Camera</h2>";
  html += "<a href='/camera'>Capture</a>";
  html += "<h2>Voice</h2>";
  html += "<a href='/record?seconds=3'>Record 3s</a> | ";
  html += "<a href='/volume'>Volume</a>";
  html += "<p>/play?url=http://host/file.wav to play audio</p>";
  html += "<h2>Status</h2>";
  html += "<a href='/status'>Status</a>";
  html += "</body></html>";
  server.send(200, "text/html", html);
}

void handleFace() {
  String expr = server.arg("expr");
  bool valid = true;
  g_customExpr = "";
  if (expr == "neutral") { avatar.setExpression(Expression::Neutral); baseExpr = Expression::Neutral; }
  else if (expr == "happy") { avatar.setExpression(Expression::Happy); baseExpr = Expression::Happy; }
  else if (expr == "sad") { avatar.setExpression(Expression::Sad); baseExpr = Expression::Sad; }
  else if (expr == "angry") { avatar.setExpression(Expression::Angry); baseExpr = Expression::Angry; }
  else if (expr == "sleepy") { avatar.setExpression(Expression::Sleepy); baseExpr = Expression::Sleepy; }
  else if (expr == "doubt") { avatar.setExpression(Expression::Doubt); baseExpr = Expression::Doubt; }
  else if (expr == "love" || expr == "eyeroll") {
    avatar.setExpression(Expression::Neutral);
    baseExpr = Expression::Neutral;
    g_customExpr = expr;
  }
  else { valid = false; }

  if (!valid) {
    server.send(400, "application/json", "{\"error\":\"unknown expression. options: neutral/happy/sad/angry/sleepy/doubt/love/eyeroll\"}");
    return;
  }
  currentExprName = expr;
  touchExprActive = false;
  if (expr != "neutral") {
    httpExprActive = true;
    httpExprTime = millis();
  } else {
    httpExprActive = false;
  }
  server.send(200, "application/json", "{\"ok\":true,\"expr\":\"" + expr + "\"}");
}

void handleServo() {
  int yaw = server.hasArg("yaw") ? server.arg("yaw").toInt() : 0;
  int pitch = server.hasArg("pitch") ? server.arg("pitch").toInt() : 450;
  int speed = server.hasArg("speed") ? server.arg("speed").toInt() : 500;
  yaw = constrain(yaw, -1280, 1280);
  pitch = constrain(pitch, 0, 900);
  speed = constrain(speed, 0, 1000);
  M5StackChan.Motion.move(yaw, pitch, speed);
  server.send(200, "application/json",
    "{\"ok\":true,\"yaw\":" + String(yaw) +
    ",\"pitch\":" + String(pitch) +
    ",\"speed\":" + String(speed) + "}");
}

void handleCamera() {
  if (!cameraReady) {
    server.send(503, "application/json", "{\"error\":\"camera not ready\"}");
    return;
  }
  camera_fb_t* old = esp_camera_fb_get();
  if (old) esp_camera_fb_return(old);
  delay(150);  // let the sensor capture a fresh frame after the flush
  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    server.send(500, "application/json", "{\"error\":\"capture failed\"}");
    return;
  }
  uint8_t* jpg_buf = NULL;
  size_t jpg_len = 0;
  bool converted = frame2jpg(fb, 80, &jpg_buf, &jpg_len);
  esp_camera_fb_return(fb);
  if (!converted || !jpg_buf) {
    server.send(500, "application/json", "{\"error\":\"jpeg conversion failed\"}");
    return;
  }
  server.sendHeader("Content-Disposition", "inline; filename=capture.jpg");
  server.send_P(200, "image/jpeg", (const char*)jpg_buf, jpg_len);
  free(jpg_buf);
}

void handleStatus() {
  float voltage = M5StackChan.getBatteryVoltage();
  float current = M5StackChan.getBatteryCurrent();
  auto angles = M5StackChan.Motion.getCurrentAngles();
  String json = "{";
  json += "\"battery_v\":" + String(voltage, 2);
  json += ",\"battery_ma\":" + String(current, 2);
  json += ",\"battery_pct\":" + String(g_battPercent);
  json += ",\"yaw\":" + String(angles.x);
  json += ",\"pitch\":" + String(angles.y);
  json += ",\"camera\":" + String(cameraReady ? "true" : "false");
  json += ",\"camera_err\":\"" + cameraError + "\"";
  json += ",\"expr\":\"" + currentExprName + "\"";
  json += ",\"uptime_s\":" + String(millis() / 1000);
  json += ",\"ip\":\"" + WiFi.localIP().toString() + "\"";
  json += ",\"rssi\":" + String(WiFi.RSSI());
  json += "}";
  server.send(200, "application/json", json);
}

void handleHome() {
  M5StackChan.Motion.goHome();
  server.send(200, "application/json", "{\"ok\":true}");
}

void handleTouch() {
  auto intensities = M5StackChan.TouchSensor.getIntensities();
  String json = "{";
  json += "\"front\":" + String(intensities[0]);
  json += ",\"middle\":" + String(intensities[1]);
  json += ",\"back\":" + String(intensities[2]);
  json += ",\"pressed\":" + String(M5StackChan.TouchSensor.isPressed() ? "true" : "false");
  json += "}";
  server.send(200, "application/json", json);
}

// GET /screen   屏幕触摸（FT6336）原始状态，用于排查"点不动"
//
// 和 /touch 不是一回事：那个是头顶的 Si12T 电容传感器。
// 这里读的是屏幕本身的触摸点，能看出按下瞬间固件到底有没有收到。
void handleScreenProbe() {
  auto t = M5.Touch.getDetail();
  String json = "{";
  json += "\"x\":" + String(t.x);
  json += ",\"y\":" + String(t.y);
  json += ",\"isPressed\":" + String(t.isPressed() ? "true" : "false");
  json += ",\"wasPressed\":" + String(t.wasPressed() ? "true" : "false");
  json += ",\"wasReleased\":" + String(t.wasReleased() ? "true" : "false");
  json += ",\"uiMode\":" + String((int)g_uiMode);
  json += ",\"loopMs\":" + String(g_loopMaxMs);
  json += ",\"loopMsNow\":" + String(g_loopLastMs);
  json += ",\"loops\":" + String(g_loopCount);
  json += ",\"downs\":" + String(g_tapDowns);
  json += ",\"hits\":" + String(g_tapHits);
  json += ",\"miss\":" + String(g_tapMiss);
  json += ",\"short\":" + String(g_tapShort);
  json += ",\"lastHeld\":" + String(g_lastHeldMs);
  json += "}";
  server.send(200, "application/json", json);
}

// ============ Audio Handlers ============

static const uint32_t MAX_RECORD_SAMPLES = RECORD_SAMPLE_RATE * 15;
static const uint32_t MAX_RECORD_BYTES = MAX_RECORD_SAMPLES * sizeof(int16_t);
static const uint32_t MAX_WAV_BYTES = 44 + MAX_RECORD_BYTES;

/**
 * 录音最终落盘的位置（PSRAM，15 秒约 480KB）。
 *
 * 但 I2S 的 DMA **不能直接写 PSRAM**：ESP32-S3 的 GDMA 访问外部 PSRAM
 * 需要走 cache 且对缓冲区有对齐与大小限制，Mic_Class 内部按普通
 * malloc 缓冲区的假设写的，指到 PSRAM 上时数据根本不会落进去——
 * 表现为缓冲区里全是没更新的旧内容，RMS 只有几十，而麦克风明明是好的
 * （同一时刻 /volume 读到 7000~10000，因为它用的是内部 RAM）。
 *
 * 所以采集走内部 RAM 的小块（micChunk），采完再 memcpy 进 audioBuffer。
 */
int16_t* audioBuffer = NULL;
uint8_t* wavBuffer = NULL;

/** DMA 直接写入的内部 RAM 缓冲，单块复用 */
static int16_t* micChunk = NULL;
// 100ms 一段。内部 RAM 紧张（WiFi + 图形已经占掉大半），
// 曾试过 1 秒一段 + 双缓冲，两块 32KB 相邻分配后堆被写坏，
// 崩在 tlsf_malloc 的断言上，只能退回小块。
static const uint32_t MIC_CHUNK_SAMPLES = RECORD_SAMPLE_RATE / 10;

void initAudioBuffers() {
  audioBuffer = (int16_t*)heap_caps_malloc(MAX_RECORD_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  wavBuffer = (uint8_t*)heap_caps_malloc(MAX_WAV_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  // DMA 写的缓冲必须在内部 RAM。
  //
  // 注意：/volume 用的是普通 malloc，能正常采到声音（RMS 上万），
  // 而这里用 heap_caps_malloc(MALLOC_CAP_INTERNAL) 只能得到恒定底噪。
  // 两者差别只有分配器，所以跟 /volume 保持一致，用普通 malloc
  // （默认堆本身就是内部 RAM）。
  micChunk = (int16_t*)malloc(MIC_CHUNK_SAMPLES * sizeof(int16_t));
  Serial.printf("Audio buffers: audio=%p wav=%p mic=%p\n", audioBuffer, wavBuffer, micChunk);
}

unsigned long lastRecordEnd = 0;
const unsigned long RECORD_COOLDOWN = 500;

float chunkRMS(int16_t* buf, int len) {
  int64_t sum = 0;
  for (int i = 0; i < len; i++) sum += (int64_t)buf[i] * buf[i];
  return sqrt((float)sum / len);
}

// ============ 录音：start / stop 异步模式 ============
// 原实现是 /record?seconds=N 同步阻塞录满再返回。
// 问题：固件单线程，阻塞期间所有 HTTP 请求排队（实测 /face 等了 5.7s），
// 导致用户无法中途点「停止」，另一台设备也无法被控制。
//
// 改为：
//   GET /record?start=1       立即返回，后台开始录，最长 maxMs
//   GET /record?stop=1        停止并返回 WAV
//   GET /record?cancel=1      放弃，丢弃已录内容
//   GET /record?seconds=N     保留原同步接口（兼容脚本）
//
// 录音期间主循环照常跑，嘴部开合、界面刷新、其他命令都不受影响。
// 状态变量已前置到文件顶部（applyLocalAction 需要较早可见）。

const int REC_SILENCE_THRESHOLD = 150;
const int REC_SPEECH_THRESHOLD = 200;
const int REC_SILENCE_NEEDED = 100;   // 约 1 秒静音后自动收尾

// 每帧推进录音（在主循环调用，不阻塞）
//
// 关键：Mic_Class 不能密集调用 record()。
//
// 实测连续 10 次 record(1600点/100ms) 的 RMS：
//   0, 0, 75, 13, 1991, 1046, 38, 35, 31, 33
// 同一时刻 /volume（单次调用）是 8712。
// 密集提交时上一次的数据还没就绪就发下一块，读到的几乎全是废值。
//
// 所以一次提交**一整段**（MIC_CHUNK_SAMPLES，1 秒），等 isRecording()
// 变 false 这段才算采完，搬进 PSRAM 后再提交下一段。
// 两段缓冲轮流用，避免上一段还没被后台任务处理完就被下一段覆盖。
void recordTick() {
  if (!g_recCapturing) return;
  if (!audioBuffer || !micChunk) return;

  // 上一段还在采，别再提交（Mic_Class 排他，抢着提交会让采集停住）
  if (M5.Mic.isRecording()) return;

  // 上一段已经采完，搬进 PSRAM 的最终位置
  if (g_recPending > 0) {
    memcpy(audioBuffer + g_recRecorded, micChunk, g_recPending * sizeof(int16_t));
    if (g_recUseVad) {
      float rms = chunkRMS(micChunk, g_recPending);
      if (!g_recSpeechDetected) {
        if (rms > REC_SPEECH_THRESHOLD) g_recSpeechDetected = true;
      } else if (rms < REC_SILENCE_THRESHOLD) {
        if (++g_recSilenceChunks >= REC_SILENCE_NEEDED) { g_recCapturing = false; }
      } else {
        g_recSilenceChunks = 0;
      }
    }
    g_recRecorded += g_recPending;
    g_recPending = 0;
  }

  if (g_recRecorded >= g_recMaxSamples) {
    g_recCapturing = false;
    return;
  }

  // 提交下一段
  int n = min((uint32_t)MIC_CHUNK_SAMPLES, g_recMaxSamples - g_recRecorded);
  if (!M5.Mic.record(micChunk, n, RECORD_SAMPLE_RATE)) return;
  g_recPending = n;
}

// GET /micdiag
//
// 对比不同采集方式在同一时刻的读数，用来定位"麦克风明明好，录进 WAV 却很小"。
// 只读诊断，不改状态。
void handleMicDiag() {
  const int N = 1600;
  startMic();

  // 连续 10 次 record()，把每次的 RMS 都返回。
  // 用来确认"同一个麦克风会话里连续采集会在第几次开始衰减"。
  String seq = "";
  int16_t* buf = (int16_t*)malloc(N * sizeof(int16_t));
  if (!buf) { server.send(500, "application/json", "{\"error\":\"malloc\"}"); return; }
  for (int k = 0; k < 10; k++) {
    memset(buf, 0, N * sizeof(int16_t));
    bool ok = M5.Mic.record(buf, N, RECORD_SAMPLE_RATE);
    float rms = ok ? chunkRMS(buf, N) : -1;
    seq += (k ? "," : "");
    seq += String(rms, 0);
  }
  free(buf);

  server.send(200, "application/json", String("{\"seq\":[") + seq + "]}");
}

// GET /record?start=1
void handleRecordStart() {
  if (g_recCapturing) {
    server.send(409, "application/json", "{\"error\":\"already recording\"}");
    return;
  }
  if (millis() - lastRecordEnd < RECORD_COOLDOWN) {
    server.send(429, "application/json", "{\"error\":\"cooldown\"}");
    return;
  }
  if (!audioBuffer || !wavBuffer) {
    server.send(500, "application/json", "{\"error\":\"buffers not ready\"}");
    return;
  }

  int maxSeconds = server.hasArg("max") ? server.arg("max").toInt() : 15;
  maxSeconds = constrain(maxSeconds, 1, 15);
  g_recMaxSamples = RECORD_SAMPLE_RATE * maxSeconds;
  g_recUseVad = server.hasArg("vad") && server.arg("vad") == "1";
  g_recRecorded = 0;
  g_recSilenceChunks = 0;
  g_recSpeechDetected = false;
  g_recCaptureStart = millis();

  if (!g_joined) M5StackChan.showRgbColor(0, 60, 0);
  startMic();
  delay(100);
  g_recCapturing = true;

  server.send(200, "application/json", "{\"ok\":true,\"recording\":true}");
}

// GET /record?stop=1  → 返回 WAV
void handleRecordStop() {
  if (!g_recCapturing && g_recRecorded == 0) {
    server.send(409, "application/json", "{\"error\":\"not recording\"}");
    return;
  }
  g_recCapturing = false;
  // 等最后一段采完再搬走。**必须有超时上限**：
  // 这是 HTTP 处理函数内部，长时间阻塞会让 lwIP 的 TCP 重传队列错乱，
  // 实测直接崩在 tcp_free_acked_segments（Guru Meditation / LoadProhibited）。
  uint32_t waitStart = millis();
  while (M5.Mic.isRecording() && millis() - waitStart < 1500) { delay(1); }
  if (g_recPending > 0 && micChunk && audioBuffer) {
    memcpy(audioBuffer + g_recRecorded, micChunk, g_recPending * sizeof(int16_t));
    g_recRecorded += g_recPending;
    g_recPending = 0;
  }
  M5.Mic.end();
  micActive = false;
  if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);

  uint32_t dataLen = g_recRecorded * sizeof(int16_t);
  if (dataLen == 0) {
    g_recRecorded = 0;
    server.send(400, "application/json", "{\"error\":\"no audio captured\"}");
    return;
  }
  uint32_t wavLen = 44 + dataLen;
  writeWavHeader(wavBuffer, dataLen);
  memcpy(wavBuffer + 44, audioBuffer, dataLen);

  server.sendHeader("Content-Disposition", "inline; filename=recording.wav");
  server.send_P(200, "audio/wav", (const char*)wavBuffer, wavLen);
  g_recRecorded = 0;
  lastRecordEnd = millis();
}

// GET /record?cancel=1
void handleRecordCancel() {
  g_recCapturing = false;
  delay(20);
  uint32_t t0 = millis();
  while (M5.Mic.isRecording() && millis() - t0 < 1500) { delay(1); }
  if (micActive) { M5.Mic.end(); micActive = false; }
  if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);
  g_recRecorded = 0;
  g_recPending = 0;
  lastRecordEnd = millis();
  server.send(200, "application/json", "{\"ok\":true,\"cancelled\":true}");
}

// GET /record  → 查状态
void handleRecordStatus() {
  server.send(200, "application/json",
    String("{\"recording\":") + (g_recCapturing ? "true" : "false") +
    ",\"joined\":" + String(g_joined ? "true" : "false") +
    ",\"samples\":" + String(g_recRecorded) +
    ",\"elapsed_ms\":" + String(g_recCapturing ? (millis() - g_recCaptureStart) : 0) + "}");
}

// GET /record?seconds=N  → 原同步接口，保留兼容
void handleRecord() {
  // 分流到新接口
  if (server.hasArg("start")) { handleRecordStart(); return; }
  if (server.hasArg("stop")) { handleRecordStop(); return; }
  if (server.hasArg("cancel")) { handleRecordCancel(); return; }
  if (!server.hasArg("seconds")) { handleRecordStatus(); return; }

  // 以下为原同步实现，逻辑不变
  if (millis() - lastRecordEnd < RECORD_COOLDOWN) {
    server.send(429, "application/json", "{\"error\":\"cooldown\"}");
    return;
  }
  if (!audioBuffer || !wavBuffer) {
    server.send(500, "application/json", "{\"error\":\"audio buffers not initialized\"}");
    return;
  }

  int seconds = server.arg("seconds").toInt();
  seconds = constrain(seconds, 1, 15);
  bool useVad = server.hasArg("vad") && server.arg("vad") == "1";
  bool showLed = !server.hasArg("led") || server.arg("led") != "0";

  uint32_t maxSamples = RECORD_SAMPLE_RATE * seconds;

  if (showLed && !g_joined) M5StackChan.showRgbColor(0, 60, 0);
  startMic();
  delay(100);

  const int chunkSize = 1600;
  uint32_t recorded = 0;
  int silenceChunks = 0;
  bool speechDetected = false;
  const int SILENCE_THRESHOLD = 150;
  const int SPEECH_THRESHOLD = 200;
  const int SILENCE_NEEDED = 30;

  while (recorded < maxSamples) {
    int n = min((uint32_t)chunkSize, maxSamples - recorded);
    M5.Mic.record(audioBuffer + recorded, n, RECORD_SAMPLE_RATE);
    recorded += n;

    if (useVad) {
      float rms = chunkRMS(audioBuffer + recorded - n, n);
      if (!speechDetected) {
        if (rms > SPEECH_THRESHOLD) speechDetected = true;
      } else {
        if (rms < SILENCE_THRESHOLD) {
          silenceChunks++;
          if (silenceChunks >= SILENCE_NEEDED) break;
        } else {
          silenceChunks = 0;
        }
      }
    }
  }

  M5.Mic.end();
  micActive = false;
  if (showLed && !g_joined) M5StackChan.showRgbColor(0, 0, 0);

  uint32_t dataLen = recorded * sizeof(int16_t);
  uint32_t wavLen = 44 + dataLen;
  writeWavHeader(wavBuffer, dataLen);
  memcpy(wavBuffer + 44, audioBuffer, dataLen);

  server.sendHeader("Content-Disposition", "inline; filename=recording.wav");
  server.send_P(200, "audio/wav", (const char*)wavBuffer, wavLen);
  lastRecordEnd = millis();
}

void handlePlay() {
  if (!server.hasArg("url")) {
    server.send(400, "application/json", "{\"error\":\"url parameter required. Usage: /play?url=http://host/file.wav\"}");
    return;
  }

  String url = server.arg("url");

  HTTPClient http;
  http.begin(url);
  http.setTimeout(10000);
  int httpCode = http.GET();
  if (httpCode != 200) {
    http.end();
    server.send(502, "application/json",
      "{\"error\":\"fetch failed\",\"url\":\"" + url + "\",\"code\":" + String(httpCode) + "}");
    return;
  }

  size_t len = http.getSize();
  if (len < 44 || len > 2000000) {
    http.end();
    server.send(400, "application/json",
      "{\"error\":\"bad size\",\"size\":" + String(len) + ",\"max\":2000000}");
    return;
  }

  if (g_playBuf) { free(g_playBuf); g_playBuf = nullptr; }

  uint8_t* wavBuf = (uint8_t*)heap_caps_malloc(len, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (!wavBuf) { wavBuf = (uint8_t*)heap_caps_malloc(len, MALLOC_CAP_8BIT); }
  if (!wavBuf) {
    http.end();
    server.send(500, "application/json", "{\"error\":\"malloc failed\",\"bytes\":" + String(len) + "}");
    return;
  }
  g_playBuf = wavBuf;

  // Streaming playback: parse WAV header, start speaker, feed PCM chunks
  // as they download. First sound comes out immediately, not after full download.
  WiFiClient* stream = http.getStreamPtr();
  size_t read = 0;
  unsigned long lastProgress = millis();

  bool started = false;
  size_t dataOffset = 0;
  size_t playEnd = 0;
  uint32_t sampleRate = 16000;
  size_t playedUpTo = 0;
  const size_t CHUNK_BYTES = 6400;

  while (read < len && (millis() - lastProgress < 10000)) {
    size_t avail = stream->available();
    if (avail > 0) {
      size_t toRead = min(avail, len - read);
      size_t got = stream->readBytes(wavBuf + read, toRead);
      read += got;
      if (got > 0) lastProgress = millis();
    } else {
      delay(1);
    }

    if (!started && read >= 44) {
      if (wavBuf[0]!='R' || wavBuf[1]!='I' || wavBuf[2]!='F' || wavBuf[3]!='F') {
        break;
      }
      size_t pos = 12;
      uint32_t dataSize = 0;
      while (pos + 8 <= read) {
        uint32_t chunkSize; memcpy(&chunkSize, wavBuf+pos+4, 4);
        if (wavBuf[pos]=='d'&&wavBuf[pos+1]=='a'&&wavBuf[pos+2]=='t'&&wavBuf[pos+3]=='a') {
          dataOffset = pos + 8; dataSize = chunkSize; break;
        }
        pos += 8 + chunkSize;
      }
      if (dataOffset > 0 && dataOffset < len) {
        memcpy(&sampleRate, wavBuf+24, 4);
        size_t audioLen = len - dataOffset;
        if (dataSize > 0 && audioLen > dataSize) audioLen = dataSize;
        playEnd = dataOffset + audioLen;
        startSpeaker();
        started = true;
        playedUpTo = dataOffset;
        g_lipData = (int16_t*)(wavBuf + dataOffset);
        g_lipSamples = audioLen / sizeof(int16_t);
        g_lipRate = sampleRate;
        g_lipSyncActive = false;
      }
    }

    if (started) {
      size_t cap = (read < playEnd) ? read : playEnd;
      size_t pending = (cap - playedUpTo) & ~((size_t)1);
      bool last = (cap >= playEnd);
      if (pending >= CHUNK_BYTES || (last && pending > 0)) {
        unsigned long w = millis();
        while (M5.Speaker.isPlaying(0) >= 2 && millis() - w < 3000) { updateLipSync(); delay(1); }
        M5.Speaker.playRaw((const int16_t*)(wavBuf + playedUpTo),
                           pending / sizeof(int16_t), sampleRate, false, 1, 0, false);
        playedUpTo += pending;
        if (!g_lipSyncActive) {
          g_lipStart = millis();
          g_lipLastUpdate = 0;
          g_lipSyncActive = true;
        }
      }
    }

    updateLipSync();
  }
  http.end();

  if (!started || playEnd == 0) {
    free(wavBuf); g_playBuf = nullptr;
    g_lipSyncActive = false;
    server.send(400, "application/json", "{\"error\":\"not a WAV or no data chunk\"}");
    return;
  }

  server.send(200, "application/json",
    "{\"ok\":true,\"streamed\":true,\"bytes\":" + String(len) +
    ",\"rate\":" + String(sampleRate) + "}");
}

// Stream mic PCM to host via TCP (for real-time STT)
void handleStream() {
  int port = server.hasArg("port") ? server.arg("port").toInt() : 7073;
  WiFiClient client;
  if (!client.connect(CALLBACK_HOST, port)) {
    server.send(502, "application/json", "{\"error\":\"stream connect failed\"}");
    return;
  }
  client.setNoDelay(true);

  bool showLed = !server.hasArg("led") || server.arg("led") != "0";
  if (showLed && !g_joined) M5StackChan.showRgbColor(0, 60, 0);
  startMic();
  delay(100);

  static int16_t chunk[1600];
  size_t sentBytes = 0;
  unsigned long t0 = millis();

  while (client.connected() && millis() - t0 < 120000) {
    M5.Mic.record(chunk, 1600, RECORD_SAMPLE_RATE);
    size_t off = 0;
    bool dead = false;
    while (off < sizeof(chunk)) {
      size_t n = client.write(((const uint8_t*)chunk) + off, sizeof(chunk) - off);
      if (n == 0) { dead = true; break; }
      off += n;
    }
    sentBytes += off;
    if (dead) break;
  }
  client.stop();
  M5.Mic.end();
  micActive = false;
  if (showLed && !g_joined) M5StackChan.showRgbColor(0, 0, 0);

  server.send(200, "application/json",
    "{\"ok\":true,\"bytes\":" + String(sentBytes) +
    ",\"secs\":" + String(sentBytes / 32000.0, 1) + "}");
}

void handleSpeech() {
  String text = server.arg("text");
  g_speechDurMs = server.hasArg("dur") ? (unsigned long)server.arg("dur").toInt() : 0;
  g_speechStart = millis();
  buildSubtitle(text);
  server.send(200, "application/json",
    "{\"ok\":true,\"text\":\"" + text + "\"}");
}

// ============ /ui 三态切换 ============
// GET /ui?mode=idle|recording|draft
void handleUi() {
  String mode = server.arg("mode");
  if ((!g_joined && mode != "idle") || (mode == "draft" && !g_draftNLines)) {
    server.send(409, "application/json", "{}");
    return;
  }
  if (mode == "idle") {
    g_uiMode = UI_IDLE;
    g_mouthOpen = 0;
    // 回待机必须把所有等待态标志一起清掉。
    //
    // 原来这里漏了 g_waitingAsr：主机识别完发 /ui?mode=idle，界面确实回了
    // 待机，但"识别中"标志还挂着。此时再点「录音」，g_uiMode 正常切到
    // RECORDING，可绘制逻辑看到 g_waitingAsr 仍为真，就把录音界面画成
    // "识别中"——录音其实已经开始，屏幕却显示在识别，且看不到"说完了"按钮。
    //
    // 等待态是"等主机回话"的临时状态，一旦回到待机就没有任何理由保留。
    g_waitingAsr = false;
    g_waitingAgent = false;
  } else if (mode == "recording") {
    g_uiMode = UI_RECORDING;
    g_recStart = millis();
    if (server.hasArg("max")) g_recMaxMs = server.arg("max").toInt();
    // 主机主动切到录音态时也要真正开始录，别只换界面
    beginCapture();
  } else if (mode == "draft") {
    g_uiMode = UI_DRAFT;
    g_mouthOpen = 0;
    g_waitingAsr = false;
  } else {
    server.send(400, "application/json", "{\"error\":\"mode must be idle/recording/draft\"}");
    return;
  }
  g_uiDirty = true;
  server.send(200, "application/json", String("{\"ok\":true,\"mode\":\"") + mode + "\"}");
}

// GET /draft?text=<UTF-8>  把文本按 6 行折行后持久显示
void handleDraft() {
  if (!g_joined || g_sentToast || (!g_waitingAgent && !g_waitingAsr && g_uiMode != UI_DRAFT)) {
    server.send(409, "application/json", "{\"error\":\"no pending draft\"}");
    return;
  }
  String text = server.arg("text");
  buildDraft(text);
  g_uiMode = UI_DRAFT;
  g_waitingAgent = false;   // 主机给了草稿，思考结束
  g_waitingAsr = false;
  g_uiDirty = true;
  server.send(200, "application/json",
    String("{\"ok\":true,\"lines\":") + String(g_draftNLines) + "}");
}

// GET /mouth?open=0..100  录音态嘴部开合（主机按音量驱动）
void handleMouth() {
  int v = server.hasArg("open") ? server.arg("open").toInt() : 0;
  if (v < 0) v = 0;
  if (v > 100) v = 100;
  g_mouthOpen = v;
  server.send(200, "application/json", String("{\"ok\":true,\"open\":") + String(v) + "}");
}

void handleVolume() {
  // 录音进行中不要插这一步：它会跟 recordTick 抢麦克风
  // （Mic_Class 的 record() 是排他的），也会打乱录音的分段节奏。
  if (g_recCapturing) {
    server.send(409, "application/json", "{\"error\":\"recording\"}");
    return;
  }
  const int sampleCount = 1600;
  int16_t* buf = (int16_t*)malloc(sampleCount * sizeof(int16_t));
  if (!buf) {
    server.send(500, "application/json", "{\"error\":\"malloc failed\"}");
    return;
  }

  startMic();
  M5.Mic.record(buf, sampleCount, RECORD_SAMPLE_RATE);

  int64_t sumSq = 0;
  int16_t peak = 0;
  for (int i = 0; i < sampleCount; i++) {
    int16_t s = buf[i];
    sumSq += (int64_t)s * s;
    if (abs(s) > peak) peak = abs(s);
  }
  free(buf);

  float rms = sqrt((float)sumSq / sampleCount);

  server.send(200, "application/json",
    "{\"rms\":" + String(rms, 1) +
    ",\"peak\":" + String(peak) +
    ",\"threshold_suggestion\":" + String((int)(rms * 2)) + "}");
}

// ============ Lip Sync ============

void updateLipSync() {
  if (!g_lipSyncActive) return;
  if (!M5.Speaker.isPlaying()) {
    g_lipSyncActive = false;
    avatar.setMouthOpenRatio(0.0f);
    return;
  }
  if (millis() - g_lipLastUpdate < 40) return;
  g_lipLastUpdate = millis();
  uint32_t pos = (uint32_t)((millis() - g_lipStart) / 1000.0f * g_lipRate);
  if (pos < g_lipSamples) {
    uint32_t win = g_lipRate / 50;
    if (pos + win > g_lipSamples) win = g_lipSamples - pos;
    int64_t sum = 0;
    for (uint32_t i = 0; i < win; i++) {
      int32_t s = g_lipData[pos + i];
      sum += (int64_t)s * s;
    }
    float rms = sqrtf((float)sum / win);
    float ratio = rms / LIP_RMS_SCALE;
    if (ratio > 1.0f) ratio = 1.0f;
    avatar.setMouthOpenRatio(ratio);
  }
}

// ============ 录音态嘴部驱动 ============
// 设计决定：音量在设备本地计算，不经 HTTP 往返。
// 理由：/volume 每次调用都要启停麦克风，实测约半数请求超时（>5s），
// 无法用于 20Hz 级别的实时驱动。
// 做法：录音态下每帧采一小段音频（约 30ms），算 RMS 映射到嘴部开合。
// 注意：麦克风与喇叭共用 I2S，录音时不能播放，故此处只在录音态生效。

static unsigned long g_mouthLastSample = 0;
static bool g_mouthMicOn = false;
// 实测（30ms 窗口）：静音底噪约 40~70，正常说话 150~600，凑近大声才能到 1500+。
// 门限按实测校准，别按整段 WAV 的 RMS 估（那是 3 秒平均值，量级差异很大）。
// 上限取 700：正常音量说话即可张开 70%~100%，避免只有凑近才看得见。
const float MOUTH_RMS_MIN = 100.0f;
const float MOUTH_RMS_MAX = 700.0f;

void updateRecordingMouth() {
  if (g_uiMode != UI_RECORDING) {
    if (g_mouthMicOn) {
      avatar.setMouthOpenRatio(0.0f);
      g_mouthOpen = 0;
    }
    return;
  }
  // 主机可用 /mouth 直接接管（open>0 时优先）
  if (g_mouthOpen > 0) {
    avatar.setMouthOpenRatio(g_mouthOpen / 100.0f);
    return;
  }

  // 同步录音模式（/record?seconds=N）会独占麦克风，此时不另开采样
  if (!micActive) return;

  if (millis() - g_mouthLastSample < 50) return;
  g_mouthLastSample = millis();

  // 异步录音进行中：直接复用刚录进 audioBuffer 的数据算电平，
  // 不再自己调 M5.Mic.record()（会和 recordTick 抢麦克风，
  // 而 Mic_Class 的 record() 是排他的，抢输的一方拿到的就是 false）。
  float rms;
  if (g_recCapturing) {
    // 采样不足一块时音频还没落盘，用 0 表示"还没张嘴"
    if (audioBuffer && g_recRecorded >= (uint32_t)REC_CHUNK) {
      rms = chunkRMS(audioBuffer + g_recRecorded - REC_CHUNK, REC_CHUNK);
    } else {
      rms = 0.0f;
    }
  } else {
    const int N = 960;  // 16000Hz × 60ms
    static int16_t buf[N];
    startMic();
    g_mouthMicOn = true;
    if (!M5.Mic.record(buf, N, RECORD_SAMPLE_RATE)) return;
    int64_t sum = 0;
    for (int i = 0; i < N; i++) sum += (int64_t)buf[i] * buf[i];
    rms = sqrtf((float)sum / N);
  }

  float r = (rms - MOUTH_RMS_MIN) / (MOUTH_RMS_MAX - MOUTH_RMS_MIN);
  if (r < 0.0f) r = 0.0f;
  if (r > 1.0f) r = 1.0f;
  // 平滑：快速张开、缓慢闭合，接近说话的视觉感受
  static float smoothed = 0.0f;
  smoothed = (r > smoothed) ? (smoothed * 0.3f + r * 0.7f)
                            : (smoothed * 0.7f + r * 0.3f);
  avatar.setMouthOpenRatio(smoothed);
}

// ============ Setup & Loop ============

void setup() {
  Serial.begin(115200);
  M5StackChan.begin();

  M5StackChan.Display().setTextSize(2);
  M5StackChan.Display().setTextColor(TFT_WHITE, TFT_BLACK);
  M5StackChan.Display().clear();
  M5StackChan.Display().setCursor(10, 10);
  M5StackChan.Display().println("Starting up...");

  // ── 自动决定身份，两台烧同一份固件 ──
  //
  // 以前靠 config.h 写死 STATIC_IP，第二台必须单独改一份再烧。
  // 烧错一次的后果很重：两台都是 .110 就直接 IP 冲突，谁都连不上，
  // 现场还看不出是谁的问题。
  //
  // 现在的规则：**开机时先探测 .110，被占就退到 .111。**
  //   谁先开机谁当 stu-a(.110)，后开机的自动当 stu-b(.111)。
  // 这比按 MAC 奇偶判定可靠——不管两块板 MAC 是什么，都不会撞。
  //
  // 探测必须在 WiFi.config 之前做：一旦配了静态 IP，
  // 自己就已经占住 .110 了，再探也没有意义。
  uint8_t mac[6] = {0};
  WiFi.macAddress(mac);

  M5StackChan.Display().print("Probe .110");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  WiFi.setSleep(false);
  {
    int tries = 0;
    while (WiFi.status() != WL_CONNECTED && tries < 30) {
      delay(500);
      M5StackChan.Display().print(".");
      tries++;
    }
  }
  // 先用 DHCP 拿到临时地址，仅用来探测同网段的 .110
  bool taken = false;
  if (WiFi.status() == WL_CONNECTED) {
    WiFiClient probe;
    // 连得上 80 端口 = 已有机器人在 .110
    if (probe.connect("192.168.137.110", 80, 1200)) {
      taken = true;
      probe.stop();
    }
  }
  // 断开，换成确定的静态地址重新上
  WiFi.disconnect();
  delay(200);

  const bool isB = taken;
  const char* deviceId = isB ? "stu-b" : "stu-a";
  const char* mdnsName = isB ? "stackchan-b" : "stackchan-a";
  M5StackChan.Display().println(isB ? " -> .111" : " -> .110");

  IPAddress staticIP(192, 168, 137, isB ? 111 : 110);
  IPAddress gateway(GATEWAY_IP);
  IPAddress subnet(SUBNET_MASK);
  IPAddress dnsIP(DNS_IP);
  WiFi.config(staticIP, gateway, subnet, dnsIP);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  WiFi.setSleep(false);
  M5StackChan.Display().print("WiFi");
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    M5StackChan.Display().print(".");
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    M5StackChan.Display().println(" OK");
    M5StackChan.Display().print("IP: ");
    M5StackChan.Display().println(WiFi.localIP().toString());
    // 把身份也打到屏幕上，现场一眼能看出哪台是哪台
    M5StackChan.Display().print(deviceId);
    M5StackChan.Display().print(" (MAC ...");
    M5StackChan.Display().print(mac[4], HEX);
    M5StackChan.Display().print(mac[5], HEX);
    M5StackChan.Display().println(")");
  } else {
    M5StackChan.Display().println(" FAIL");
  }

  if (MDNS.begin(mdnsName)) {
    MDNS.addService("http", "tcp", 80);
  }

  // 事件上报任务：必须在 WiFi 起来之后启，否则第一个任务会白跑
  startEventSender();

  initAudioBuffers();
  M5StackChan.Display().println(audioBuffer ? "Audio OK" : "Audio FAIL");

  M5StackChan.Display().print("Camera...");
  cameraReady = initCamera();
  M5StackChan.Display().println(cameraReady ? " OK" : " FAIL");

  imuReady = M5.Imu.isEnabled();
  M5StackChan.Display().println(imuReady ? "IMU OK" : "IMU N/A");

  server.on("/", handleRoot);
  server.on("/face", handleFace);
  server.on("/servo", handleServo);
  server.on("/camera", handleCamera);
  server.on("/status", handleStatus);
  server.on("/home", handleHome);
  server.on("/touch", handleTouch);
  server.on("/screen", handleScreenProbe);
  server.on("/record", handleRecord);
  server.on("/stream", handleStream);
  server.on("/play", handlePlay);
  server.on("/volume", handleVolume);
  server.on("/micdiag", handleMicDiag);
  server.on("/speech", handleSpeech);
  server.on("/ui", handleUi);
  server.on("/draft", handleDraft);
  server.on("/mouth", handleMouth);
  server.begin();

  M5StackChan.Display().println("Server started!");
  delay(1500);

  auto *mouth    = new CustomMouth();
  auto *eyeR     = new CustomEye(false);
  auto *eyeL     = new CustomEye(true);
  auto *browR    = new CustomBrow(false);
  auto *browL    = new CustomBrow(true);
  auto *mouthPos = new BoundingRect(148, 163);
  auto *eyeRPos  = new BoundingRect(93, 230);
  auto *eyeLPos  = new BoundingRect(96, 103);
  auto *browRPos = new BoundingRect(67, 230);
  auto *browLPos = new BoundingRect(70, 103);
  auto *face = new Face(mouth, mouthPos, eyeR, eyeRPos, eyeL, eyeLPos,
                        browR, browRPos, browL, browLPos);
  avatar.init();
  avatar.setFace(face);
  avatar.setExpression(Expression::Neutral);

  M5StackChan.Motion.goHome(300);
}

void loop() {
  if (g_joined && millis() - lastInteraction >= JOIN_IDLE_MS && !g_recCapturing) {
    g_joined = false;
    g_uiMode = UI_IDLE;
    g_sentToast = g_waitingAgent = g_waitingAsr = false;
    g_draftNLines = 0;
    g_uiDirty = true;
    M5StackChan.showRgbColor(0, 0, 0);
    notifyEvent("session.leave", VOICE_PORT, 0, 0);
  }
  // 主循环耗时：两次 loop 之间的间隔就是"触摸采样周期"。
  // 超过 ~200ms 的话，一次短促点击会整个落在空隙里被吞掉。
  {
    unsigned long now = millis();
    if (g_loopAt != 0) {
      g_loopLastMs = now - g_loopAt;
      if (g_loopLastMs > g_loopMaxMs) g_loopMaxMs = g_loopLastMs;
    }
    g_loopAt = now;
    g_loopCount++;
  }

  M5StackChan.update();
  server.handleClient();

  // WiFi auto-reconnect
  static unsigned long lastWifiCheck = 0;
  if (millis() - lastWifiCheck > 30000) {
    lastWifiCheck = millis();
    if (WiFi.status() != WL_CONNECTED) {
      WiFi.disconnect();
      WiFi.reconnect();
    }
  }

  if (millis() < 5000) { delay(10); return; }

  // Shake detection
  if (imuReady && millis() - lastShakeCheck > 50) {
    lastShakeCheck = millis();
    float ax = 0, ay = 0, az = 0;
    M5.Imu.getAccelData(&ax, &ay, &az);
    float mag = sqrtf(ax*ax + ay*ay + az*az);
    float delta = fabsf(mag - prevAccelMag);
    prevAccelMag = mag;

    if (delta > SHAKE_THRESHOLD) {
      shakeCount++;
    } else if (shakeCount > 0) {
      shakeCount--;
    }

    if (shakeCount >= 3 && millis() - lastShakeReaction > SHAKE_COOLDOWN) {
      lastShakeReaction = millis();
      shakeCount = 0;
      avatar.setExpression(Expression::Doubt);
      touchExprActive = true;
      touchExprTime = millis();
      if (!g_joined) M5StackChan.showRgbColor(255, 255, 0);
      M5StackChan.Motion.move(400, 450, 500);
      delay(200);
      if (!g_joined) M5StackChan.showRgbColor(0, 255, 255);
      M5StackChan.Motion.move(-400, 450, 500);
      delay(200);
      if (!g_joined) M5StackChan.showRgbColor(255, 0, 255);
      M5StackChan.Motion.move(200, 450, 500);
      delay(200);
      if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);
      M5StackChan.Motion.goHome(300);
      notifyCallback("shake", TOUCH_PORT);
    }
  }

  // Touch reactions
  bool swiped = false;
  if (M5StackChan.TouchSensor.wasSwipedForward()) {
    swiped = true;
    avatar.setExpression(Expression::Happy);
    touchExprActive = true;
    touchExprTime = millis();
    if (!g_joined) M5StackChan.showRgbColor(255, 50, 50);
    M5StackChan.Motion.movePitch(600, 400);
    delay(300);
    M5StackChan.Motion.movePitch(300, 400);
    delay(300);
    if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);
    notifyCallback("pet", TOUCH_PORT);
  }
  if (M5StackChan.TouchSensor.wasSwipedBackward()) {
    swiped = true;
    avatar.setExpression(Expression::Doubt);
    touchExprActive = true;
    touchExprTime = millis();
    notifyCallback("pet_reverse", TOUCH_PORT);
  }
  // 头顶触摸传感器（Si12T）—— 原本用 for(5) delay(8) + delay(50) 去抖，
  // 阻塞主循环 40~90ms，会整个吞掉屏幕点击。改为非阻塞状态机：
  // 记录候选按下时刻，下一次循环再回看是否仍按着，等价于去抖但不阻塞。
  static bool headCandidate = false;
  static unsigned long headCandidateAt = 0;
  static int headHits = 0;
  static bool headHandled = false;
  static unsigned long headLastTap = 0;

  bool headNow = M5StackChan.TouchSensor.isPressed();

  if (M5StackChan.TouchSensor.wasPressed() && !swiped) {
    headCandidate = true;
    headCandidateAt = millis();
    headHits = 1;
    headHandled = false;
  }

  if (headCandidate && !headHandled) {
    // 每 8ms 采一次样，累计 5 次仍按着才算有效（原逻辑等价）
    if (millis() - headCandidateAt >= 8) {
      headCandidateAt = millis();
      if (headNow) headHits++;
      if (headHits >= 3) {
        headHandled = true;
        lastInteraction = millis();
        unsigned long now = millis();
        if (headLastTap > 0 && (now - headLastTap) < DOUBLE_TAP_WINDOW) {
          headLastTap = 0;
          avatar.setExpression(Expression::Happy);
          touchExprActive = true;
          touchExprTime = millis();
          if (!g_joined) M5StackChan.showRgbColor(255, 100, 100);
          notifyCallback("tap", TOUCH_PORT);
        } else {
          headLastTap = now;
          if (!g_joined) M5StackChan.showRgbColor(50, 50, 100);
        }
      } else if (headHits < 3 && !headNow) {
        headCandidate = false;   // 松开了，取消候选
      }
      if (headHits > 6) headCandidate = false;  // 兜底
    }
  }

  // LED 反馈的自动熄灭（替代原来的 delay(50)）
  static unsigned long ledOffAt = 0;
  static bool ledPending = false;
  if (headHandled && !ledPending) {
    ledPending = true;
    ledOffAt = millis() + 50;
  }
  if (ledPending && millis() >= ledOffAt) {
    ledPending = false;
    if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);
  }

  // Screen touch
  // ── 丢按的四个原因与修法（按发现顺序） ──
  //
  // 1) 头顶传感器那段原来 delay(8)×5 + delay(50)，阻塞主循环 40~90ms。
  //    这期间屏幕"按下→抬起"整个过去了，wasPressed() 返回 false，点击被吞。
  //    → 已把头顶传感器改成非阻塞状态机（见上），主循环不再被卡。
  //
  // 2) screenWasTouched 一旦置 true 而漏掉 wasReleased，就永久卡住，
  //    之后所有点击全失效，必须重启才恢复。→ 加超时自解锁。
  //
  // 3) 用户点按落点常比按钮边缘偏出几像素。→ inRegion() 已加 6px 容差。
  //
  // 4) 事件上报曾同步发 HTTP（connect 超时 800ms），每次点击都把主循环
  //    卡住几百毫秒，下一次点击正好落在空隙里被丢弃。
  //    → 改成入队 + 独立任务发送（见 eventSenderTask）。
  //    实测修前主循环峰值 649ms，修后稳定 14ms。
  //
  // 关于边沿：不要再依赖 wasPressed/wasReleased 的瞬时边沿。
  // 判定改用 isPressed() 驱动自维护状态机，理由见下面这段说明。
  static bool screenDown = false;
  static int  screenDownX = 0, screenDownY = 0;
  static int  screenLastX = 0, screenLastY = 0;
  static unsigned long screenDownAt = 0;

  M5.update();
  auto t = M5.Touch.getDetail();

  // 判定思路：不依赖任何一个瞬时边沿，自己维护"手指当前是否按着"。
  //
  // M5Unified 的 Touch_Class 里，wasPressed() 只在 touch_begin 那一帧为真，
  // wasReleased() 只在 touch_end 那一帧为真，而 touch_end 下一帧就滑成 none
  // （见 Touch_Class.inl:112 的三元表达式）。主循环只要有**一帧**错过这个
  // 窗口，那次点击就永久消失——这正是"点好几次才中"的来源。
  //
  // isPressed() 不同：它反映的是当前这一刻的真实状态（state & mask_touch），
  // 只要手指还按着就一直为真，不会因为错过某一帧而丢失语义。
  // 所以用它驱动一个自维护的按下/松开状态机，松手那一帧无论来得多晚都能补上。
  bool nowPressed = t.isPressed();

  if (nowPressed) {
    if (!screenDown) {
      screenDown = true;
      screenDownAt = millis();
      screenDownX = t.x; screenDownY = t.y;
      screenLastX = t.x; screenLastY = t.y;
      g_tapDowns++;
    } else {
      // 按住期间更新最新坐标
      screenLastX = t.x; screenLastY = t.y;
    }
  }

  // 松手：只看"上一轮按着、这一轮不按了"，不等 wasReleased() 的边沿。
  if (screenDown && !nowPressed) {
    screenDown = false;
    // 按下时长过滤：<40ms 多为悬浮/静电抖动误触发，不是真点击
    unsigned long held = millis() - screenDownAt;
    g_lastHeldMs = (int)held;
    if (held >= 40) {
      // 用按下点和最后点取中点：手指微动或滑出边缘仍能判中
      int px = (screenDownX + screenLastX) / 2;
      int py = (screenDownY + screenLastY) / 2;
      handleScreenTap(px, py);
    } else {
      g_tapShort++;
    }
  }

  updateLipSync();
  updateRecordingMouth();
  recordTick();
  pollBattery();

  // 录音到上限（15 秒）统一处理：停止采集 + 通知主机来取。
  // 原实现有两套独立计时器（g_recStart 的 UI 计时 + g_recRecorded 的采样计数），
  // 会先后各发一次 event，主机收到重复通知。这里合并为一处。
  //
  // 注意：不自动回待机——录音结束后停在录音态还是回待机，由主机决定
  // （它要先 /record?stop=1 取走 WAV，再推草稿）。
  static bool recLimitNotified = false;
  if (g_recCapturing) {
    recLimitNotified = false;
    bool uiTimeUp = (g_recStart > 0 && millis() - g_recStart >= g_recMaxMs);
    bool samplesFull = (g_recRecorded >= g_recMaxSamples);
    if (uiTimeUp || samplesFull) {
      g_recCapturing = false;
      if (!g_joined) M5StackChan.showRgbColor(0, 0, 0);
      avatar.setMouthOpenRatio(0.0f);
      g_waitingAsr = true;
      g_waitingAsrAt = millis();
      g_uiDirty = true;
      recLimitNotified = true;
      notifyEvent("record.full", VOICE_PORT, 0, 0);
    }
  }

  // 「已发送」提示到时后回待机
  if (g_sentToast && millis() - g_sentToastAt >= SENT_TOAST_MS) {
    g_sentToast = false;
    g_uiMode = UI_IDLE;
    // 回待机就清空所有等待态，和 /ui?mode=idle 保持一致
    g_waitingAsr = false;
    g_waitingAgent = false;
    g_uiDirty = true;
  }

  // "识别中"超时保护：主机 30 秒没回音就回待机，避免界面卡死
  if (g_waitingAsr && millis() - g_waitingAsrAt >= WAITING_ASR_MAX_MS) {
    g_waitingAsr = false;
    g_uiMode = UI_IDLE;
    g_uiDirty = true;
  }

  // "思考中"超时保护：主机 60 秒没给草稿就回待机
  if (g_waitingAgent && millis() - g_waitingAgentAt >= WAITING_AGENT_MAX_MS) {
    g_waitingAgent = false;
    g_uiDirty = true;
  }

  // 等待态期间锁定「思考」表情，防止被其他逻辑（触摸/HTTP/呼吸）改回去。
  // 只在表情确实不是 Doubt 时才调用，避免每帧重复设值引起重绘抖动。
  if (g_waitingAsr || g_waitingAgent) {
    if (baseExpr != Expression::Doubt) {
      baseExpr = Expression::Doubt;
      avatar.setExpression(Expression::Doubt);
    }
    touchExprActive = false;  // 不被触摸表情复位覆盖
  }

  // Reset touch expression after 3 seconds
  if (touchExprActive && (millis() - touchExprTime > 3000)) {
    touchExprActive = false;
    avatar.setExpression(baseExpr);
    avatar.setEyeOpenRatio(1.0);
    avatar.setLeftGaze(0, 0);
    avatar.setRightGaze(0, 0);
    avatar.setIsAutoBlink(true);
  }

  // Reset HTTP expression after 30 seconds
  // 注意：等待态（识别中/思考中）期间不自动复位，否则表情会在等待途中变回 neutral。
  if (httpExprActive && (millis() - httpExprTime > 30000)
      && !g_waitingAsr && !g_waitingAgent) {
    httpExprActive = false;
    baseExpr = Expression::Neutral;
    currentExprName = "neutral";
    g_customExpr = "";
    avatar.setExpression(Expression::Neutral);
  }

  delay(10);
}
