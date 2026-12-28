/**
 * StackChan 设备协议 —— 共享常量与类型
 *
 * 这里只放"设备和主机之间约定的东西"，不放实现。
 * 前后端都可以 import（src/devices/ 与 server/devices/ 共用）。
 *
 * 坐标系：设备屏幕左上角为原点，x ∈ [0,320), y ∈ [0,240)
 * 依据：out 屏为 320×240，触摸坐标由 FT6336 直接上报像素值
 */

/** 屏幕尺寸（像素） */
export const SCREEN = { width: 320, height: 240 } as const;

/**
 * 设备 UI 三态。对应设计文档 2.2 的三种布局。
 * - idle      待机：脸全屏 + 双按钮 + 表情持续变化
 * - recording 录音：脸保留，眼睛专注，音量条 + 倒计时
 * - draft     agent 草稿：脸让位，文字全屏 + 修改/发送按钮
 */
export type DeviceUiMode = "idle" | "recording" | "draft";

/**
 * 设备上报的事件类型。
 *
 * 命名规则：`领域.动作`。前两类由设备主动发起，后两类由主机回推。
 */
export type DeviceEventType =
  // —— 录音 ——
  | "record.start" // 学生按下"🎤 说话"
  | "record.end" // 录音结束，携带音频
  | "record.cancel" // 学生中途放弃
  // —— 草稿态交互 ——
  | "draft.send" // 学生点"✓ 发送"，payload.text 为最终文本
  | "draft.edit" // 学生点"✎ 修改"
  | "draft.nextPage" // 翻页
  | "session.join"
  | "session.leave"
  | "agent.request" // 学生点"🤖 让 agent"，请主机生成草稿
  // —— 主机回推（设备侧订阅用） ——
  | "peer.recording" // 另一台正在录音（同场软锁提示）
  | "peer.speaking" // 另一台正在发言

/** 设备端可执行的动作指令（主机 → 设备） */
export type DeviceCommand =
  | { type: "ui"; mode: DeviceUiMode }
  | { type: "speech"; text: string; page?: number }
  | { type: "emotion"; emotion: DeviceEmotion }
  | { type: "look"; yaw: number; pitch: number; speed?: number }
  | { type: "record.start" }
  | { type: "record.stop" };

/**
 * 设备表情。与 openapi 固件的 `/face?expr=` 一一对应。
 *
 * 固件实际支持 8 种（比早期设计多 love 和 eyeroll），
 * 取值必须与固件 handleFace() 的字符串完全一致。
 */
export type DeviceEmotion =
  | "neutral"
  | "happy"
  | "angry"
  | "sad"
  | "doubt"
  | "sleepy"
  | "love"
  | "eyeroll";

/** 固件支持的完整表情列表，供校验与 UI 选择器使用 */
export const DEVICE_EMOTIONS: readonly DeviceEmotion[] = [
  "neutral",
  "happy",
  "sad",
  "angry",
  "doubt",
  "sleepy",
  "love",
  "eyeroll",
] as const;

/** 录音规格。与固件 config.h 中的 RECORD_* 宏保持一致。 */
export const RECORD = {
  /** 软上限：到点自动停止并开始识别 */
  maxMs: 15000,
  /** 从此时起屏幕上提示剩余时间 */
  warnMs: 10000,
  sampleRate: 16000,
  channels: 1,
  bitsPerSample: 16,
} as const;

/** 由录音规格推算的最大 WAV 体积（字节，含 44 字节头） */
export const RECORD_MAX_BYTES =
  Math.ceil((RECORD.maxMs / 1000) * RECORD.sampleRate * RECORD.channels * (RECORD.bitsPerSample / 8)) + 44;

/**
 * 屏幕点击分区表。
 *
 * 坐标全部来自设计文档 2.3，由 FT6336 的上报坐标直接判定（不经过 LVGL 控件命中）。
 * 分区必须与固件 `onScreenTap()` 里的 `inRect` 调用保持一致；改动时两边同步。
 *
 * 注意：FT6336 虽能上报多点数量，但固件只取第一组坐标，因此这里按单点处理。
 */
export interface TapRegion {
  /** 所属 UI 状态 */
  mode: DeviceUiMode;
  /** 原始区域名，调试用 */
  name: string;
  /** 左上角 x */
  x: number;
  /** 左上角 y */
  y: number;
  /** 宽 */
  w: number;
  /** 高 */
  h: number;
  /** 命中后上报的事件 */
  event: DeviceEventType;
}

export const TAP_REGIONS: readonly TapRegion[] = [
  // 待机：两个按钮并排（设计 2.2 状态 1）
  { mode: "idle", name: "speak", x: 12, y: 178, w: 144, h: 37, event: "record.start" },
  { mode: "idle", name: "agent", x: 164, y: 178, w: 144, h: 37, event: "agent.request" },
  // 录音：单个结束按钮（设计 2.2 状态 2）
  { mode: "recording", name: "stop", x: 60, y: 185, w: 200, h: 40, event: "record.end" },
  // 草稿：修改 / 发送 / 翻页（设计 2.2 状态 3）
  { mode: "draft", name: "edit", x: 20, y: 180, w: 130, h: 40, event: "draft.edit" },
  { mode: "draft", name: "send", x: 170, y: 180, w: 130, h: 40, event: "draft.send" },
  { mode: "draft", name: "nextPage", x: 240, y: 0, w: 80, h: 32, event: "draft.nextPage" },
] as const;

/** 判定点是否落在矩形内（右下开区间，与固件 inRect 一致） */
export function inRect(
  x: number,
  y: number,
  r: { x: number; y: number; w: number; h: number },
): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/**
 * 按当前 UI 状态与触摸坐标，解析出应该触发的事件。
 *
 * 与固件 onScreenTap 的 switch(ui_mode) 等价：不在当前状态下命中的区域一律忽略，
 * 避免"录音时误触到待机按钮"这类跨状态误操作。
 */
export function resolveTap(
  mode: DeviceUiMode,
  x: number,
  y: number,
): DeviceEventType | null {
  for (const region of TAP_REGIONS) {
    if (region.mode !== mode) continue;
    if (inRect(x, y, region)) return region.event;
  }
  return null;
}

/**
 * 待机表情按时长分级（设计 2.2.3）。
 *
 * 之所以要"漂移"而不是固定表情：待机是整场对话中停留最久的状态，
 * 表情静止会让机器人很快失去存在感。
 *
 * @param idleMs 距上次交互的毫秒数
 */
export function idleEmotionFor(idleMs: number): DeviceEmotion {
  if (idleMs < 30_000) return "neutral";
  if (idleMs < 60_000) return "doubt";
  if (idleMs < 90_000) return "doubt";
  return "sleepy";
}

/** 该表情是否已进入"犯困"阶段（用于触发配套的呼吸放缓等动作） */
export function isSleepyPhase(idleMs: number): boolean {
  return idleMs >= 90_000;
}
