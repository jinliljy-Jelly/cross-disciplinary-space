首次编译前，复制 `config.example.h` 为同目录的 `config.h`，在本机填写热点名与密码。请勿提交真实配置。

# 固件（StackChan / M5Stack CoreS3）

两台实体机器人运行同一份固件。**不需要为每台改配置再分别编译**——固件启动时会自己探测身份。

> 当前版本 **v11-battery**（2026-12-23），两台机器人均已真机验证。
>
> 与 v10-touchfix 的差别：
> - 屏幕左上角新增电量显示（电池图标 + 百分比）
> - 录音态布局调整：读秒移到进度条上方，与电量并排
>
> v10-touchfix（2026-12-22）相对 v9-audio：
> - 触摸事件上报改成入队 + 独立任务，不再阻塞主循环（峰值 649ms → 14ms）
> - 点击判定不再依赖瞬时边沿，改用 `isPressed()` 驱动状态机（命中 10/10）
> - 修复状态串味：回待机后不清等待标志，导致再点录音显示"识别中"

## 电量显示

屏幕左上角画一个小电池 + 百分比，所有状态都在同一位置，只有草稿态让位到右上角
（那里是翻页按钮的地盘）。

- 每 10 秒读一次电压（I2C 操作，不能每帧做），绘制只读缓存值
- 电压转百分比用分段线性表，比线性插值准——锂电放电曲线不是直线，
  4.0V 其实还有七成电
- ≤10% 变红闪烁
- `GET /status` 里的 `battery_pct` 是同一个值，可以从电脑直接核对

录音态顶部三者从上到下是：电量(左上角) + 读秒(居中，同一行) → 进度条。
读秒原本在进度条下方，挪上来是为了给电量腾位置，同时保持进度条的起点和宽度不变。

## 一句话说明

机器人是学生的语音输入 + 文字确认终端。**AI 跑在电脑上，机器人本地不跑任何模型**。
它负责：录音并交给电脑、把电脑生成的草稿显示在屏幕上、按学生点击决定发不发送。

## 文件

| 文件 | 说明 |
|---|---|
| `openapi-fw.ino` | 主固件，单文件 Arduino sketch（约 2250 行） |
| `config.h` | 热点名/密码、静态 IP、回调地址 |

编译产物（`.bin`）不入库，见下方「编译」。

## 两台机器人怎么区分

`setup()` 里会先探测 `192.168.137.110` 是否被占用：

| 探测结果 | 分配到 | 网页上的成员 |
|---|---|---|
| `.110` 空闲 | `stu-a` / `192.168.137.110` / `stackchan-a` | chen |
| `.110` 已被占 | `stu-b` / `192.168.137.111` / `stackchan-b` | lin |

屏幕开机时会显示自己的身份和 MAC 后两字节。所以**先开机的是 A，后开机的是 B**。

## 网络要求（写死在固件里，改一个就要重烧）

| 要求 | 值 | `config.h` 里对应 |
|---|---|---|
| SSID | `<YOUR_WIFI_SSID>` | `WIFI_SSID` |
| 密码 | `<YOUR_WIFI_PASSWORD>` | `WIFI_PASSWORD` |
| 频段 | **2.4GHz** | 无宏，ESP32-S3 硬件限制，不支持 5GHz |
| 机器人 IP 段 | `192.168.137.x` | `STATIC_IP` / `GATEWAY_IP` / `DNS_IP` |
| 电脑 IP | `192.168.137.1` | `CALLBACK_HOST` |

**Windows 移动热点的默认网段正好是 `192.168.137.0/24`**，所以用它不用改任何东西。
换成手机热点、路由器 WiFi、Mac 热点时，上面几项通常全都不对，必须改 `config.h` 重烧两台。

`STATIC_IP` 和 `MDNS_NAME` 实际值会被开机自动探测覆盖（见上一节），
但 `CALLBACK_HOST` 不会被覆盖——它决定了机器人把事件推给谁，换电脑网段变了就要改。

## 编译

需要 arduino-cli 和 `m5stack:esp32@3.3.10` 核心。

```powershell
# 清代理，否则 arduino-cli 可能走代理卡住
Remove-Item Env:NO_PROXY,Env:no_proxy,Env:HTTP_PROXY,Env:HTTPS_PROXY,Env:http_proxy,Env:https_proxy -EA SilentlyContinue

# 指向 arduino-cli 的数据目录和用户目录（换电脑后路径可能不同）
$env:ARDUINO_DIRECTORIES_DATA="<你的路径>\arduino\data"
$env:ARDUINO_DIRECTORIES_USER="<你的路径>\arduino\user"

# 在 openapi-fw 目录里编译
cd openapi-fw
arduino-cli.exe compile --fqbn m5stack:esp32:m5stack_cores3 --output-dir out .
```

**目录名必须和 `.ino` 同名**——这是 Arduino 的硬规定，`openapi-fw/openapi-fw.ino` 才能编译。
所以仓库里这个目录叫 `openapi-fw` 而不是 `firmware`，改名会导致
`Can't open sketch: main file missing`。

编译产物（`out/`、`build/`）已被 `.gitignore` 忽略，不入库——从源码能重新编出来。

## 烧录

16MB 全片写入，`merged.bin` 由编译自动生成。

```powershell
# 先确认端口和 MAC，别烧错机器
esptool --port COM3 flash_id

# 烧录
esptool --chip esp32s3 -p COM3 -b 460800 `
  --before default-reset --after hard-reset write-flash `
  --flash-mode dio --flash-size 16MB --flash-freq 80m `
  0x0 out/openapi-fw.ino.merged.bin
```

端口在不同电脑上不同（可能是 COM3 / COM4）。**烧录前先 `flash_id` 读 MAC 确认是哪一台。**

## 屏幕上的六个状态

| 状态 | 显示 | 触发 |
|---|---|---|
| 待机 | 「录音」「Agent」两个按钮 | 默认 |
| 录音 | 进度条 + 倒计时 + 「说完了」 | 点「录音」 |
| 识别中 | 「识别中...」 | 点「说完了」，等电脑返回 |
| 思考中 | 「思考中...」 | 点「Agent」，等电脑生成 |
| 草稿 | 6 行文字 + 「麦克风」「发送」 | 电脑推草稿 |
| 已发送 | 「已发送」（900ms 后回待机） | 点「发送」 |

## 两条交互路径（刻意不对称）

| | 录音路 | Agent 路 |
|---|---|---|
| 流程 | 说话 → 传电脑 → 文字直接上网页 | 点 Agent → 电脑生成 → **草稿上屏 → 学生确认** |
| 要不要确认 | **不要** | **要** |

原因：录音是学生亲口说的，说什么就是什么；草稿是 AI 替他写的，必须过目。
学生觉得草稿方向不对，可以在草稿态点「麦克风」转回录音，用自己的话说。

## 电脑端调用固件的接口

```
界面
  GET /ui?mode=idle|recording|draft
  GET /draft?text=<中文>          自动折行 6 行
  GET /mouth?open=0~100

表情动作
  GET /face?expr=neutral|happy|sad|angry|doubt|sleepy|love|eyeroll
  GET /servo?yaw=&pitch=&speed=
  GET /home

录音
  GET /record?start=1&max=15     开始（立即返回，异步）
  GET /record?stop=1             停止，返回 WAV
  GET /record?cancel=1
  GET /volume

状态与诊断
  GET /status                    电量/角度/IP
  GET /screen                    屏幕触摸判定计数（排查"点不动"用）
  GET /touch                     头顶三区电容值
  GET /camera                    拍照，返回 JPEG
```

## 固件向电脑推的事件

```
POST http://192.168.137.1:7072/touch     ← 屏幕按钮
POST http://192.168.137.1:7070/touch     ← 头顶传感器

{"event":"touch","type":"agent.request","x":234,"y":198,"mode":0}
```

`type` 取值：`record.start` | `record.end` | `record.full` | `agent.request` |
`draft.send` | `draft.edit` | `screen_tap`（点在按钮外，带原始坐标）

**端口别搞混**：屏幕按钮走 7072，头顶传感器走 7070。

## 改固件时必须知道的坑

### 1. 不要在绘制回调里用 `Serial.printf`

绘制跑在 `drawLoop` 任务里，栈极小。加一行 printf 就会触发
`Guru Meditation Error: Stack canary watchpoint triggered (drawLoop)`，
表现为设备不断重启、"改了代码完全没反应"。极难定位。

### 2. Arduino 不前置变量声明

只前置函数原型。靠前的函数要用某个变量，该变量必须定义在文件顶部。

### 3. 事件上报必须异步

触摸事件通过队列 + 独立任务（`eventSenderTask`）发送。**不要改回同步 HTTP**——
`client.connect()` 最坏阻塞 800ms，会把主循环卡住，期间按下又抬起的点击全部丢失。
实测改回同步后主循环峰值 649ms，改异步后稳定 14ms。

### 4. 触摸判定不要依赖瞬时边沿

M5Unified 的 `wasPressed()` / `wasReleased()` 都只在**那一帧**为真，
下一帧就变 `none`。主循环只要错过一帧，那次点击就永久消失。
现在用 `isPressed()` 驱动自维护的按下/松开状态机。
排查时看 `GET /screen` 的 `downs` / `hits` / `miss` / `short` 计数。

### 5. 等待态标志要清干净

`g_waitingAsr` / `g_waitingAgent` 表示"等电脑回话"。任何状态切换
（回待机、开始录音、点 Agent、点发送）都必须把它们清掉，
否则会出现"再点录音却显示识别中"这类状态串味问题。

## 验证与备份

改完固件后的固定动作：改动 → 编译 → 烧录 → **真机验证** → 备份 → 核对 SHA。

**不要只备份 `.ino`，`config.h` 也要**——里面是热点名和 IP。

出厂镜像可回滚到出厂固件，保存在开发机的 `firmware-backup/` 下（体积 16MB，不入库）。
