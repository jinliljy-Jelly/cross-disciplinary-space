/**
 * WAV 处理 —— 设备上传录音的校验与解析
 *
 * 设备按 16kHz / 单声道 / 16bit PCM 输出，与 Whisper 输入规格一致，不需要重采样。
 * 这里只做两件事：确认收到的确实是一段可用的语音，以及算出它的时长。
 *
 * 为什么不用现成库：只需要读 44 字节头，引入依赖不值得；
 * 而且校验逻辑放在这里可以被测试覆盖，比隐式信任设备更稳。
 */

import { RECORD } from "../../src/devices/protocol";

/** WAV 头部解析结果 */
export interface WavInfo {
  /** 声道数 */
  channels: number;
  /** 采样率 */
  sampleRate: number;
  /** 位深 */
  bitsPerSample: number;
  /** 音频时长（毫秒） */
  durationMs: number;
  /** PCM 数据字节数 */
  dataBytes: number;
}

/** 校验不通过的原因 */
export type WavError =
  | "too_short" // 不足 44 字节，连头都不完整
  | "bad_signature" // 不是 RIFF/WAVE
  | "bad_format" // 不是 PCM，或规格不符
  | "empty"; // 没有音频数据

/**
 * 解析并校验 WAV。
 *
 * 只接受 `RECORD` 规定的规格（16kHz / 单声道 / 16bit / PCM），
 * 避免设备配置漂移后静默产出识别质量很差的音频。
 */
export function inspectWav(buf: Buffer): { ok: true; info: WavInfo } | { ok: false; error: WavError } {
  if (buf.length < 44) return { ok: false, error: "too_short" };

  // RIFF....WAVE
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return { ok: false, error: "bad_signature" };
  }

  // 顺序扫描 chunk，找到 fmt 与 data。
  // 不能假设 fmt 一定在 12 字节处：有些编码器会先塞 LIST/INFO 之类的块。
  let offset = 12;
  let fmt: { channels: number; sampleRate: number; bitsPerSample: number; audioFormat: number } | null = null;
  let dataBytes = -1;

  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (id === "fmt " && body + 16 <= buf.length) {
      fmt = {
        audioFormat: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bitsPerSample: buf.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      // 设备可能把 data 大小写成 0（边录边写），按剩余长度兜底
      dataBytes = size === 0 || body + size > buf.length ? buf.length - body : size;
      break;
    }

    // chunk 按偶数字节对齐
    offset = body + size + (size % 2);
    if (size < 0) break;
  }

  if (!fmt) return { ok: false, error: "bad_format" };
  if (dataBytes <= 0) return { ok: false, error: "empty" };
  if (fmt.audioFormat !== 1) return { ok: false, error: "bad_format" }; // 1 = PCM
  if (fmt.channels !== RECORD.channels) return { ok: false, error: "bad_format" };
  if (fmt.sampleRate !== RECORD.sampleRate) return { ok: false, error: "bad_format" };
  if (fmt.bitsPerSample !== RECORD.bitsPerSample) return { ok: false, error: "bad_format" };

  const bytesPerSecond = (fmt.sampleRate * fmt.channels * fmt.bitsPerSample) / 8;
  const durationMs = Math.round((dataBytes / bytesPerSecond) * 1000);

  return {
    ok: true,
    info: {
      channels: fmt.channels,
      sampleRate: fmt.sampleRate,
      bitsPerSample: fmt.bitsPerSample,
      durationMs,
      dataBytes,
    },
  };
}

/**
 * 录音是否"太短"（几乎肯定是误触，不值得送去识别）。
 * 阈值取 300ms：低于这个长度基本只有环境噪声。
 */
export function isTooShort(info: WavInfo): boolean {
  return info.durationMs < 300;
}

/** 录音是否超过软上限（设备侧应该已截断，这里兜底） */
export function isTooLong(info: WavInfo): boolean {
  return info.durationMs > RECORD.maxMs + 500;
}

/**
 * 去掉 WAV 头，取出裸 PCM。
 * 有些 ASR 实现（含 faster-whisper 的裸流接口）接收 PCM 更省事。
 */
export function toPcm(buf: Buffer): Buffer {
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "data") {
      const n = size === 0 || body + size > buf.length ? buf.length - body : size;
      return buf.subarray(body, body + n);
    }
    offset = body + size + (size % 2);
  }
  return Buffer.alloc(0);
}

/** 把裸 PCM 包成 WAV（给测试造样例用，也可用于把 ASR 输出回灌给设备） */
export function wrapPcm(
  pcm: Buffer,
  opts: { sampleRate?: number; channels?: number; bitsPerSample?: number } = {},
): Buffer {
  const sampleRate = opts.sampleRate ?? RECORD.sampleRate;
  const channels = opts.channels ?? RECORD.channels;
  const bitsPerSample = opts.bitsPerSample ?? RECORD.bitsPerSample;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // fmt chunk 大小
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
