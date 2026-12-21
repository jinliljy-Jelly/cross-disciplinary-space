# StackChan 设备层环境变量

把以下内容按需加到 `.env`（**不要提交真实值**）。

## 语音识别（可选）

不配置时，设备层照常工作（点屏幕、表情、转头、agent 草稿），
只是**语音输入不可用**——上传录音会返回 503，并提示"可先用文字输入"。

```bash
# 启用 faster-whisper（CPU int8，离线，10 秒语音约 1.3 秒）
ASR_ENGINE=faster-whisper
ASR_PYTHON=python3
ASR_SCRIPT=./tools/asr_worker.py
ASR_MODEL=small          # tiny/base/small/medium；中文建议 small 起步
```

`ASR_SCRIPT` 指向一个从 stdin 读 WAV、向 stdout 写 JSON 的工作脚本：

```python
# tools/asr_worker.py 参考实现（需 pip install faster-whisper）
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

## 设备网络

两台设备需与主机在同一局域网。建议在路由器上为设备做**静态 IP 绑定**，
否则地址变化后需要在网页/接口里重新登记。

| 设备 | 建议 IP | 绑定成员 |
|---|---|---|
| stu-a | 192.168.1.11 | chen |
| stu-b | 192.168.1.12 | lin |

## 说明

设备的 `baseUrl` 通过注册接口传入，不写死在环境变量里：

```bash
curl -X POST http://localhost:3001/api/v1/devices/stu-a/register \
  -H 'Content-Type: application/json' \
  -d '{"baseUrl":"http://192.168.1.11","memberId":"chen"}'
```
