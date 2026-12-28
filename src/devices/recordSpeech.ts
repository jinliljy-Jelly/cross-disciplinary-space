import { RECORD } from "./protocol";

// 浏览器录音通常为 WebM 或 MP4。通过浏览器解码、混音并重采样为设备 ASR 使用的 PCM。
async function pcmWav(blob: Blob) {
  const context = new OfflineAudioContext(1, 1, RECORD.sampleRate);
  const audio = await context.decodeAudioData(await blob.arrayBuffer());
  const samples = Math.min(audio.length, RECORD.sampleRate * RECORD.maxMs / 1000);
  const bytes = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(bytes);
  function label(offset: number, text: string) {
    new Uint8Array(bytes, offset, text.length).set(new TextEncoder().encode(text));
  }
  label(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RECORD.sampleRate, true);
  view.setUint32(28, RECORD.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, samples * 2, true);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  for (let i = 0; i < samples; i++) {
    const value = channels.reduce((sum, channel) => sum + channel[i], 0) / channels.length;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true);
  }
  return bytes;
}

export async function recordSpeech(
  signal: AbortSignal,
  started: (stop: () => void) => void,
  processing: () => void,
) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    throw Error("请通过 HTTPS 或本机地址使用麦克风，也可以输入文字。");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  let timer: number | undefined;
  let recorder: MediaRecorder | undefined;
  const stop = () => {
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };
  const chunks: Blob[] = [];
  try {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(Error("录音失败，请重试"));
      recorder.start();
      signal.addEventListener("abort", stop, { once: true });
      timer = window.setTimeout(stop, RECORD.maxMs);
      started(stop);
    });
  } finally {
    signal.removeEventListener("abort", stop);
    clearTimeout(timer);
    stream.getTracks().forEach((track) => track.stop());
  }
  signal.throwIfAborted();
  processing();
  const response = await fetch("/api/v1/voice/transcribe", {
    method: "POST",
    body: await pcmWav(new Blob(chunks)),
    headers: { "Content-Type": "audio/wav" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.text?.trim()) throw Error(result?.error || "没有识别到语音，请重试。");
  return result.text.trim() as string;
}
