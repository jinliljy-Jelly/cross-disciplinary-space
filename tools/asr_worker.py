#!/usr/bin/env python3
"""
faster-whisper 识别脚本

由 server/devices/asr.ts 以子进程方式调用：
    python asr_worker.py --model small  < input.wav  > result.json

约定（与 asr.ts 严格对应，改动任何一边都要同步）：
    输入    stdin 上是完整的 WAV 字节流
    输出    stdout 只有一行 JSON：
              {"text": "识别出的文字", "language": "zh"}
            识别失败时 text 为空字符串，退出码仍为 0
    错误    诊断信息一律写 stderr。asr.ts 会把 stderr 当作失败原因展示，
            所以成功时不要往 stderr 写任何东西。

为什么用 stdin 而不是给一个文件路径：
    主机那边 WAV 在内存里，写临时文件再删会多一次磁盘往返，
    而且并发识别时还要自己管文件名冲突。管道最省事。

模型缓存：
    首次运行会从 HuggingFace 下载模型（small 约 480MB），
    之后缓存在 %USERPROFILE%\\.cache\\huggingface。演示现场没网也能跑。
"""

import argparse
import io
import json
import sys
import wave

# Windows 上 Python 默认按系统代码页（中文环境是 GBK）写 stdout，
# 而读它的一方（asr.ts）是按 UTF-8 解析的，中文会变成一串问号。
# 这里直接改掉 stdio 的编码，不依赖调用方有没有设 PYTHONUTF8。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")
    except Exception:
        # 老版本 Python 没有 reconfigure；调用方设了 PYTHONIOENCODING 也一样能用
        pass

# 允许的最大音频时长（秒）。固件上限 15 秒，这里放宽到 30 秒防误判，
# 主要目的是挡住"主机传了个异常大的文件"把内存吃满。
MAX_SECONDS = 30


def die(msg: str) -> None:
    """向 stderr 写一行原因后退出。asr.ts 会把这句话原样展示给学生。"""
    sys.stderr.write(msg)
    sys.exit(0)


def punctuate(segments):
    """保留识别原文，按词间停顿和中文语气补标点。"""
    import re

    def ending(text):
        clause = re.split(r"[，。！？,!?；;]", text)[-1].strip()
        question = re.search(
            r"(吗|呢|怎么样|好不好|对不对|行不行|可不可以|是谁|在哪里|多少钱|怎么办)$"
            r"|^(请问|为什么|怎么|如何|谁|能否|是否|能不能|有没有|你觉得怎么样)", clause)
        return "？" if question else "。"

    pieces = []
    for seg in segments:
        words = seg.words or []
        if words and "".join(w.word for w in words).strip() == seg.text.strip():
            pieces.extend((w.start, w.end, w.word) for w in words)
        else:
            pieces.append((seg.start, seg.end, seg.text))

    text = ""
    previous = None
    for start, end, raw in pieces:
        left, right = text.rstrip(), raw.lstrip()
        if not right:
            text += raw
            continue
        if left and previous is not None and re.search(r"[\u3400-\u9fff]$", left) and re.match(r"[\u3400-\u9fff]", right):
            gap = start - previous
            spaced = left != text or right != raw
            if (gap >= 0.4 or spaced) and not left.endswith(("的", "和", "把", "在", "因为", "所以", "如果", "但是")) and not right.startswith(("吗", "呢", "吧", "的", "了")):
                mark = ending(left)
                text = left + (mark if mark == "？" or gap >= 0.9 else "，")
                raw = right
        text += raw
        previous = end

    text = text.strip()
    if not re.search(r"[\u3400-\u9fff]", text):
        return text
    # 连读时，仅在较明确的转折、提问位置补断句。
    text = re.sub(r"([\u3400-\u9fff]{5,}?)(?=但是|不过我|所以我|然后我们|另外我)", r"\1，", text)
    text = re.sub(r"([\u3400-\u9fff]{5,}?)(?=大家觉得|你们觉得|请问)", r"\1。", text)
    if text[-1] not in "，。！？；：、,.!?;:…":
        closing = re.search(r'[”’」』）】"]*$', text).group()
        body = text[:len(text)-len(closing)]
        if body and body[-1] not in "。！？.!?…":
            text = body + ending(body) + closing
    return text


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="small")
    ap.add_argument("--language", default="zh")
    args = ap.parse_args()

    raw = sys.stdin.buffer.read()
    if len(raw) < 44:
        die("音频太短")

    # 先校验 WAV 头，把"不是 WAV"和"没声音"两种失败分开报。
    # 否则一个坏文件会被 whiper 当成静音，学生只会看到"没听清"，
    # 而真正的原因是主机那头取录音取坏了。
    try:
        with wave.open(io.BytesIO(raw), "rb") as w:
            n_frames = w.getnframes()
            rate = w.getframerate()
            channels = w.getnchannels()
            width = w.getsampwidth()
    except Exception as e:
        die(f"不是有效的 WAV: {e}")

    if rate <= 0 or n_frames <= 0:
        die("没有声音")

    seconds = n_frames / rate
    if seconds > MAX_SECONDS:
        die(f"录音过长（{seconds:.0f} 秒）")
    # 0.3 秒以下基本是误触，交给主机报"说得太短"
    if seconds < 0.3:
        die("说得太短了")

    # 只支持 16bit。固件固定输出 16000Hz/单声道/16bit，
    # 出现别的格式说明链路被改过，直接报出来比让模型瞎猜好。
    if width != 2:
        die(f"不支持的位深: {width * 8}bit")
    if channels != 1:
        die(f"不支持多声道: {channels}")

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        die("未安装 faster-whisper")

    try:
        # CPU + int8：演示用的笔记本没有独显，int8 量化在 CPU 上快 2~3 倍，
        # 中文小模型的准确率损失可以接受。
        #
        # args.model 既可以是模型名（small/base/tiny，会去 HuggingFace 拉），
        # 也可以是本地目录。**演示时应该用本地目录**：现场网络不可靠，
        # 而 HuggingFace 在国内经常连不上，等到开场才发现模型下不下来就晚了。
        model = WhisperModel(args.model, device="cpu", compute_type="int8")
    except Exception as e:
        die(f"模型加载失败: {e}")

    try:
        with wave.open(io.BytesIO(raw), "rb") as w:
            audio = w.readframes(n_frames)

        # 用 numpy 把 int16 转成 [-1, 1] 的 float32，这是 faster-whisper 要的格式。
        # 直接传 bytes 它会当成未归一化的数据，结果全是乱码。
        import numpy as np

        samples = np.frombuffer(audio, dtype=np.int16).astype(np.float32) / 32768.0

        # 自动增益。
        #
        # StackChan 的麦克风录出来的电平很保守：外放 440Hz 满音量时峰值
        # 只有 -22 dBFS 左右，而 whisper 对这种小信号经常一个字都吐不出来
        # （实测同一段话先归一化再识别就正常了）。这里统一拉到 -3 dBFS。
        #
        # 用百分位而不是最大值：偶尔一下爆音会把 max 顶到满量程，
        # 按它算增益等于没放大；99.5 分位更能代表真实语音的响度。
        # 只放大不缩小——本来就录得够响的录音不该被压。
        peak = float(np.percentile(np.abs(samples), 99.5))
        if peak > 1e-4:
            gain = (10 ** (-3 / 20.0)) / peak
            if gain > 1.0:
                samples = np.clip(samples * gain, -1.0, 1.0)

        segments, info = model.transcribe(
            samples,
            language=args.language,
            beam_size=5,
            word_timestamps=True,
            # VAD 打开：学生说话前后常有半秒静音，
            # 不裁掉的话 whisper 容易在开头幻想出一句无关的话。
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 300},
            # 强制简体输出。
            #
            # whisper 的 language="zh" 只表示"中文"，**不分简繁**——它把
            # 两者当成同一语言的书写变体，训练语料里繁简都有，最后吐哪种
            # 取决于这段音频匹配到哪类语料，跟是哪台机器人无关。
            # 实测同一句话不加提示会输出"你是誰"，加了就变成"你是谁"。
            #
            # prompt 必须**短**。试过更长的写法：
            #     "以下是普通话的句子，请使用简体中文转写。"
            # 对正常长度的句子没问题，但遇到短促/低质量的录音时，
            # 模型会顺着 prompt 的语境往下编，把内容带偏：
            #     短录音 test-rec.wav：无提示→"试试"，长提示→空
            #     短录音 raw.wav     ：无提示→"你好"，长提示→"您好４４。"
            # 换成这两个字的短提示后，三段测试音频的输全部正确。
            initial_prompt="简体中文",
        )
        text = punctuate(segments)
    except Exception as e:
        die(f"识别失败: {e}")

    # 只输出一行干净 JSON。任何 print 都会污染 asr.ts 的 JSON.parse。
    print(
        json.dumps(
            {"text": text, "language": getattr(info, "language", args.language)},
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
