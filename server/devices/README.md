# StackChan 设备层

两台 StackChan 机器人与网页的接入层。**AI 跑在电脑上，设备本地不跑模型。**

## 数据怎么流

```
学生点「录音」              设备本地立刻切界面（不等主机）
    ↓
学生说话                   设备采集，屏幕嘴角随真实音量动
    ↓
学生点「说完了」            设备停采，显示「识别中...」
    ↓
设备 POST 电脑:7070/touch  {"event":"touch","type":"record.end","x":183,"y":209,"mode":1}
    ↓
主机 GET 设备:80/record?stop=1   ← 主机主动拉，设备不会自己上传
    ↓
ASR 转文字
    ↓
主机 GET 设备/ui?mode=draft
    GET 设备/draft?text=...        ← 文字出现在机器人屏幕上
    GET 设备/face?expr=doubt       ← 「请你确认」的表情
    ↓
学生点「发送」→ draft.send → 进对话记录
```

**为什么录音是主机来拉而不是设备推上去**：固件把录音留在 PSRAM 缓冲里，
主机取一次就清空。ESP32 主动上传要额外占一份缓冲，拉取只要一次短连接。

## 端口

| 端口 | 谁在听 | 用途 |
|---|---|---|
| 3001 | 主服务 | 网页 API、设备命令下发 |
| **7070** | **转发桥** | **固件写死的回调地址，原样转到 3001** |

固件里 `CALLBACK_HOST "192.168.137.1"` + 端口 `7070` + 路径 `/touch` 都是编死的。
改固件就要重刷每一台，所以主机侧起一个薄桥 `server/devices/bridge.ts` 接住它。
7070 被别的程序占用时桥会安静放弃，不影响主服务启动。

## 设备识别

固件回调**不带 deviceId**——设备不知道自己被主机叫成什么。所以按来源 IP 反查：

| 来源 IP | 设备 id | 绑定成员 |
|---|---|---|
| 192.168.137.**110** | `stu-a` | chen |
| 192.168.137.**111** | `stu-b` | lin |
| 127.0.0.1 | `stu-a` | 本机联调专用 |

IP 在固件 `config.h` 的 `STATIC_IP` 里。第二台烧录时改成 `.111` 即可。

## 网络前提

电脑要开**移动热点**，机器人连这个热点：

```
热点名    <YOUR_WIFI_SSID>
密码      <YOUR_WIFI_PASSWORD>
频段      2.4GHz，channel 6（强制，5GHz 连不上）
电脑 IP   192.168.137.1
```

热点必须一直开着。机器人断电后连不回来。

## 语音识别

不配置时，**其余功能全部正常**（点屏幕、表情、转头、草稿），只是语音输入不可用。
失败时主机会把设备拉回待机，不会让它停在「识别中...」干等 30 秒超时。

```bash
# 联调用：把录音时长当文字回显，验证链路通不通
ASR_ENGINE=mock

# 真识别：本地离线，CPU int8，10 秒语音约 1.3 秒
ASR_ENGINE=faster-whisper
ASR_PYTHON=python3
ASR_SCRIPT=./tools/asr_worker.py
ASR_MODEL=small          # tiny/base/small/medium；中文建议 small 起步
```

`ASR_SCRIPT` 指向一个从 stdin 读 WAV、向 stdout 写 JSON 的脚本：

```python
# tools/asr_worker.py（需 pip install faster-whisper）
import sys, json, argparse
from faster_whisper import WhisperModel

p = argparse.ArgumentParser(); p.add_argument("--model", default="small")
args = p.parse_args()
audio = sys.stdin.buffer.read()

model = WhisperModel(args.model, device="cpu", compute_type="int8")
segments, info = model.transcribe(audio, language="zh", vad_filter=True)
text = "".join(s.text for s in segments).strip()
print(json.dumps({"text": text, "language": info.language}, ensure_ascii=False))
```

## 注册设备

```bash
curl -X POST http://192.168.137.1:3001/api/v1/devices/stu-a/register \
  -H 'Content-Type: application/json' \
  -d '{"baseUrl":"http://192.168.137.110","memberId":"chen"}'

curl -X POST http://192.168.137.1:3001/api/v1/devices/stu-b/register \
  -H 'Content-Type: application/json' \
  -d '{"baseUrl":"http://192.168.137.111","memberId":"lin"}'
```

## 接口一览

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/touch` | **固件回调原样入口**（7070 桥转发到这里） |
| POST | `/api/v1/devices/:id/register` | 登记设备地址与绑定成员 |
| POST | `/api/v1/devices/callback` | 标准格式回调（带 deviceId，便于测试） |
| GET | `/api/v1/devices` | 设备列表 + 录音锁 + ASR 状态 |
| POST | `/api/v1/devices/:id/draft` | 给指定设备推草稿（**只推一台**） |
| POST | `/api/v1/devices/:id/command` | 下发命令（表情、转头、UI） |

## 发到设备的接口

| 路径 | 说明 |
|---|---|
| `/ui?mode=idle\|recording\|draft` | 切界面 |
| `/draft?text=<中文>` | 草稿文字，固件自动折行 6 行 × 18 字 |
| `/face?expr=neutral\|happy\|sad\|angry\|doubt\|sleepy\|love\|eyeroll` | 表情 |
| `/servo?yaw=&pitch=&speed=` | 转头 |
| `/record?start=1&max=15` | 开始录音（立即返回） |
| `/record?stop=1` | 停止并返回 WAV |
| `/record?cancel=1` | 放弃这次录音 |
| `/record` | 查是否在录 |
| `/status` | 电量、角度、IP、RSSI |

## 测试

```bash
npm test        # 93 个，含闭环与桥接的端到端用例
```

闭环相关的三个测试文件：

- `tests/devicesPipeline.test.ts` — 取 WAV、去重、失败回退、指令顺序
- `tests/devicesBridge.test.ts` — 固件 `/touch` → 桥 → 主服务 → 推草稿
- `tests/devicesAudio.test.ts` — WAV 校验与草稿分页
