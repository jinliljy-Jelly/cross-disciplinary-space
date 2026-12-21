/**
 * StackChan 设备层 —— 模块入口
 *
 * 分层：
 *   protocol.ts  前后端共享的协议常量（点击分区、录音规格、表情分级）
 *   registry.ts 谁在线 / 什么状态 / 谁在录音（纯内存状态机）
 *   client.ts   主机 → 真机的 HTTP 下发
 *   audio.ts    录音上传的 WAV 校验与解析
 *   asr.ts      语音识别适配层（可插拔，默认 faster-whisper）
 *   routes.ts   Fastify 路由，把以上串起来
 *   mock.ts     无硬件开发用的假设备
 *
 * 接入方式（在 server/index.ts 里）：
 *   import { registerDevices } from "./devices";
 *   await registerDevices(app);
 */

export { registerDevices, paginate, PAGE_LINES, LINE_CHARS, makeEvent } from "./routes";
export type { DevicesOptions } from "./routes";
export { DeviceRegistry } from "./registry";
export type { DeviceRecord, IncomingEvent, DeviceBroadcast } from "./registry";
export { dispatch, dispatchAll, commandToRequest, uiCommand, speechCommand, emotionCommand } from "./client";
export type { DispatchResult } from "./client";
export { inspectWav, isTooShort, isTooLong, toPcm, wrapPcm } from "./audio";
export type { WavInfo, WavError } from "./audio";
export { engineFromEnv, fasterWhisperEngine, nullEngine } from "./asr";
export type { AsrEngine, AsrResult, Transcript } from "./asr";
export { MockDevice, createMockPair } from "./mock";
export type { RecordedCommand } from "./mock";
