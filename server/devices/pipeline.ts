/**
 * 录音闭环 —— 从「学生点说完了」到「草稿回到屏幕」
 *
 * 这是整套设备交互里最容易出错的一环，单独拿出来是因为它有明确的时序：
 *
 *   1. 设备上报 record.end        （学生点了「说完了」）
 *   2. 主机 GET /record?stop=1    （取回 WAV，设备此时已停止采集）
 *   3. ASR 转文字
 *   4. 主机 GET /ui?mode=draft + /draft?text=   （文字上屏）
 *
 * 三个必须处理的现实情况：
 *
 * **并发**：同一台设备连续点两次「说完了」，或设备重发，会产生两次 record.end。
 * 取 WAV 是"取走即清空"的语义，并发取会让后一次拿到空包或错误内容。
 * 因此按设备 id 串行化，重复请求直接合并到进行中的那一次。
 *
 * **失败要回退**：ASR 失败或超时，设备会一直停在「识别中...」直到 30 秒超时。
 * 这里必须主动把它拉回待机，并给出可读提示，而不是让它干等。
 *
 * **录音太短/太吵**：VAD 判断不出人声时，不该把噪声当发言。返回明确的失败原因。
 */

import type { DeviceRegistry } from "./registry";
import type { AsrEngine, AsrResult } from "./asr";
import {
  dispatch,
  fetchRecording,
  speechCommand,
  uiCommand,
  cancelRecording,
} from "./client";
import type { DeviceEmotion, DeviceUiMode } from "../../src/devices/protocol";

/** 闭环的可观测结果，供日志、WebSocket 广播和测试断言 */
export type TranscriptOutcome =
  | {
      ok: true;
      deviceId: string;
      memberId: string;
      text: string;
      durationMs: number;
      elapsedMs: number;
      /** 这条结果从哪来：student=录音转写，agent=agent 生成 */
      source: TranscriptSource;
    }
  | {
      ok: false;
      deviceId: string;
      memberId: string;
      /** 给用户看的中文说明 */
      message: string;
      /** 机器可读的原因，便于前端分支处理 */
      reason:
        | "no_audio"
        | "too_short"
        | "asr_unavailable"
        | "no_speech"
        | "asr_failed"
        | "device_offline"
        | "agent_unavailable"
        | "agent_failed";
    };

/**
 * 结果从哪条路来。
 *
 * 两条路**不对称**，这是产品设定的核心：
 *
 *   录音路：学生有想说的 → 说话 → 主机取 WAV 转文字入库 → 设备回待机
 *           **没有草稿，没有确认。** 他亲口说了，说什么就是什么。
 *
 *   Agent 路：学生没想说的 → 点 Agent → **网页端用已有的 reply() 生成发言**
 *            → 推到机器人屏幕 → **学生确认后才发**
 *           因为是别人替他写的，他必须过目。
 *
 * Agent 路的生成逻辑不在这里——网页端 src/ai.ts 已经有完整的
 * reply() / offlineReply() / filterAutoMention()，服务端再实现一遍
 * 只会分叉。这里只负责把网页算好的文字推到屏幕上。
 */
export type TranscriptSource = "student" | "agent";

/** 推草稿到屏幕时用的参数 */
export interface PushDraftInput {
  deviceId: string;
  /** 要显示的文字 */
  text: string;
  /** 来源：agent 生成，还是学生自己说的 */
  source: TranscriptSource;
}

export interface PipelineOptions {
  registry: DeviceRegistry;
  asr: AsrEngine;
  fetchImpl?: typeof fetch;
  /** 录音转写成功后的回调，此时文字已交给主机入库 */
  onTranscript?: (r: {
    deviceId: string;
    memberId: string;
    text: string;
    durationMs: number;
  }) => void;
  /** 失败回调，便于前端提示"没听清" */
  onFailure?: (r: { deviceId: string; memberId: string; message: string; reason: string }) => void;
  /**
   * 学生点了「Agent」。
   *
   * 服务端不自己生成发言——网页端 src/ai.ts 已经有完整的 reply()，
   * 连同 offlineReply（无 key 时的离线兜底）、成员人设、引用过滤。
   * 这里只是把"某台设备的某个人要求发言"这件事播出去，
   * 由网页生成后调 pushDraft 把文字送回屏幕。
   */
  onAgentRequest?: (r: { deviceId: string; memberId: string; baseUrl: string }) => void;
  /** 草稿态的表情，默认 doubt（表示"请你确认"） */
  draftEmotion?: DeviceEmotion;
}

/** 单台设备正在进行中的取录音任务，用于合并重复触发 */
interface InFlight {
  promise: Promise<TranscriptOutcome>;
}

export class RecordPipeline {
  private opts: PipelineOptions;
  private inFlight = new Map<string, InFlight>();

  constructor(opts: PipelineOptions) {
    this.opts = opts;
  }

  /**
   * 处理一次 record.end。
   *
   * 同一设备重复调用会拿到同一个 Promise，不会重复取 WAV。
   */
  handleRecordEnd(deviceId: string): Promise<TranscriptOutcome> {
    const existing = this.inFlight.get(deviceId);
    if (existing) return existing.promise;

    const promise = this.run(deviceId).finally(() => {
      this.inFlight.delete(deviceId);
    });
    this.inFlight.set(deviceId, { promise });
    return promise;
  }

  /**
   * 把网页算好的一段发言推到机器人屏幕上，等学生确认。
   *
   * 这是 Agent 路的终点。生成逻辑在网页端（src/ai.ts 的 reply()），
   * 服务端只负责送达——不重复实现，避免两套 prompt 分叉。
   *
   * 学生在屏幕上看这段文字，点「发送」才真正发出；点麦克风则转回录音，
   * 用自己的话说。所以这里推上去的只是一份草稿，不是既定发言。
   */
  async pushDraft(input: PushDraftInput): Promise<TranscriptOutcome> {
    const { registry, fetchImpl = fetch } = this.opts;
    const device = registry.get(input.deviceId);

    if (!device) {
      return {
        ok: false,
        deviceId: input.deviceId,
        memberId: "",
        message: "设备未注册",
        reason: "device_offline",
      };
    }
    const memberId = device.memberId;
    if (!device.baseUrl) {
      return this.fail(input.deviceId, memberId, "设备未登记地址", "device_offline");
    }

    const text = input.text.trim();
    if (!text) {
      await this.restoreIdle(device.baseUrl, fetchImpl);
      return this.fail(input.deviceId, memberId, "没有可显示的草稿", "agent_failed");
    }

    await this.showDraft(device.baseUrl, fetchImpl, text, input.deviceId);
    return {
      ok: true,
      deviceId: input.deviceId,
      memberId,
      text,
      durationMs: 0,
      elapsedMs: 0,
      source: "agent",
    };
  }

  /** 设备被点了「Agent」：通知网页去生成发言。服务端不自己造内容 */
  notifyAgentRequest(deviceId: string): { ok: boolean; memberId?: string } {
    const device = this.opts.registry.get(deviceId);
    if (!device) return { ok: false };
    this.opts.onAgentRequest?.({
      deviceId,
      memberId: device.memberId,
      baseUrl: device.baseUrl,
    });
    return { ok: true, memberId: device.memberId };
  }

  private async run(deviceId: string): Promise<TranscriptOutcome> {
    const { registry, asr, fetchImpl = fetch } = this.opts;
    const device = registry.get(deviceId);

    if (!device) {
      return {
        ok: false,
        deviceId,
        memberId: "",
        message: "设备未注册",
        reason: "device_offline",
      };
    }
    const memberId = device.memberId;

    // 设备不在线时连请求都发不出去，直接放弃并让上层清理 UI。
    //
    // 注意：不能用 registry 的 online 判定当守门条件。设备刚发来 record.end，
    // 说明它此刻一定活着；而 online 是"30 秒内有心跳"的惰性标记，
    // 用户在屏幕上思考几秒再点「说完了」，很可能刚好被判离线，
    // 结果录音被白白丢弃。这里只查记录是否存在，实际可达性交给下面的
    // fetchRecording —— 它连不上会明确返回 no_audio。
    if (!device.baseUrl) {
      return this.fail(deviceId, memberId, "设备未登记地址", "device_offline");
    }

    // ── 第 2 步：取回 WAV ──
    const fetched = await fetchRecording(device.baseUrl, fetchImpl);
    if (!fetched.ok) {
      await this.restoreIdle(device.baseUrl, fetchImpl);
      return this.fail(deviceId, memberId, fetched.reason, "no_audio");
    }

    // ── 第 3 步：转写 ──
    if (!asr.available()) {
      await this.restoreIdle(device.baseUrl, fetchImpl);
      return this.fail(
        deviceId,
        memberId,
        "语音识别未配置，可先用打字输入",
        "asr_unavailable",
      );
    }

    const result: AsrResult = await asr.transcribe(fetched.wav, { language: "zh" });
    if (!result.ok || !result.transcript) {
      await this.restoreIdle(device.baseUrl, fetchImpl);
      const reason = result.error === "no_speech" ? "no_speech" : "asr_failed";
      return this.fail(
        deviceId,
        memberId,
        result.message ?? "没听清，再说一次",
        reason,
      );
    }

    const text = result.transcript.text.trim();
    if (!text) {
      await this.restoreIdle(device.baseUrl, fetchImpl);
      return this.fail(deviceId, memberId, "没听清，再说一次", "no_speech");
    }

    const durationMs = estimateDurationMs(fetched.wav);
    if (durationMs < 300) {
      await this.restoreIdle(device.baseUrl, fetchImpl);
      return this.fail(deviceId, memberId, "说得太短了，说完再点发送", "too_short");
    }

    // ── 第 4 步：文字交给主机，设备这边就结束了 ──
    //
    // 录音这条路**不走草稿确认**。学生已经亲口说了，他说什么就是什么；
    // 再让 agent 改写一遍、再让他确认一遍，等于怀疑他自己的表达。
    // 文字直接交给主机入库（onTranscript），屏幕回到待机即可。
    //
    // 只有「Agent」那条路才需要草稿上屏 + 学生确认——
    // 因为那是别人（agent）替他写的，他必须过目。
    registry.setUiMode(deviceId, "idle");
    registry.setEmotion(deviceId, "neutral");
    await dispatch(device.baseUrl, uiCommand("idle"), fetchImpl);

    const outcome: TranscriptOutcome = {
      ok: true,
      deviceId,
      memberId,
      text,
      durationMs,
      elapsedMs: result.transcript.elapsedMs,
      source: "student",
    };
    this.opts.onTranscript?.({ deviceId, memberId, text, durationMs });
    return outcome;
  }

  /** 把草稿推上屏幕：先切 UI 再发文字，顺序不能反 */
  private async showDraft(
    baseUrl: string,
    fetchImpl: typeof fetch,
    text: string,
    deviceId: string,
  ): Promise<void> {
    const { registry } = this.opts;
    const emotion = this.opts.draftEmotion ?? "doubt";

    registry.setUiMode(deviceId, "draft" as DeviceUiMode);
    registry.setEmotion(deviceId, emotion);

    // 固件点「说完了」后已经自己切到「识别中」，这里直接下发草稿即可；
    // /draft 内部会把 UI 切到 draft。但仍显式切一次，避免固件停在中间态。
    await dispatch(baseUrl, uiCommand("draft"), fetchImpl);
    await dispatch(baseUrl, speechCommand(text), fetchImpl);
    await dispatch(baseUrl, { type: "emotion", emotion }, fetchImpl);
  }

  /** 失败时把设备拉回待机，避免它一直停在「识别中...」等超时 */
  private async restoreIdle(baseUrl: string, fetchImpl: typeof fetch): Promise<void> {
    await dispatch(baseUrl, uiCommand("idle"), fetchImpl);
  }

  private fail(
    deviceId: string,
    memberId: string,
    message: string,
    reason: Extract<TranscriptOutcome, { ok: false }>["reason"],
  ): TranscriptOutcome {
    this.opts.onFailure?.({ deviceId, memberId, message, reason });
    return { ok: false, deviceId, memberId, message, reason };
  }
}

/**
 * 从 WAV 头推算时长（毫秒）。
 *
 * 不依赖 audio.ts 的完整校验：隔壁已经校验过格式，这里只要长度。
 * 解析失败返回 0，上层按"太短"处理。
 */
export function estimateDurationMs(wav: Buffer): number {
  if (wav.length < 44) return 0;
  // 标准 WAV：offset 24 = 采样率，28 = 字节率，40 = 数据长度
  const byteRate = wav.readUInt32LE(28);
  const dataLen = wav.length - 44;
  if (byteRate <= 0) return 0;
  return Math.round((dataLen / byteRate) * 1000);
}

/**
 * 解析固件 /touch 回调的极简 JSON。
 *
 * 固件发送的是 `{"event":"touch","type":"record.end","x":152,"y":224,"mode":1}`，
 * 没有 deviceId —— 因为它不知道自己被叫成什么。所以 deviceId 由 URL 或
 * 来源 IP 映射得到，这个函数只负责事件部分。
 */
export interface FirmwareTouchPayload {
  type: string;
  x: number;
  y: number;
  mode: number;
}

export function parseFirmwareTouch(raw: unknown): FirmwareTouchPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.type !== "string" || !o.type) return null;
  return {
    type: o.type,
    x: typeof o.x === "number" ? o.x : 0,
    y: typeof o.y === "number" ? o.y : 0,
    mode: typeof o.mode === "number" ? o.mode : -1,
  };
}

/** 固件的 UiMode 数值 → 主机用字符串 */
export function modeFromFirmware(mode: number): DeviceUiMode | null {
  if (mode === 0) return "idle";
  if (mode === 1) return "recording";
  if (mode === 2) return "draft";
  return null;
}
