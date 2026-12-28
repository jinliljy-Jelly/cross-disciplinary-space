/**
 * 设备 HTTP 客户端 —— 主机把命令推给真机
 *
 * 基于 zziying/stackchan-openapi 固件的 REST 风格接口。
 * 该固件的接口是 GET + query 参数，所以这里统一用 GET。
 *
 * 容错原则：设备是"尽力而为"的外设，下发失败不能让主流程抛异常。
 * 所有方法都返回结果对象而不是 throw，调用方自行决定是否降级。
 */

import type { DeviceCommand, DeviceEmotion } from "../../src/devices/protocol";

/** 下发结果。ok=false 时 reason 说明原因，便于日志与界面上报 */
export interface DispatchResult {
  ok: boolean;
  reason?: string;
  /** 设备返回的正文（调试用，截断到 200 字符） */
  body?: string;
}

/**
 * 单次请求超时。
 *
 * 局域网内存 100ms，但**第一次用 mDNS 名字访问**要多算：
 * 系统要先发 UDP 组播查询、等设备回应，Windows 上通常 300~1200ms，
 * 设备忙时会更久。若仍按 1.5s 卡，首次连接会被误判成"设备不可达"，
 * 而实际上设备一直好好的——排查时会往网络、防火墙方向白跑。
 *
 * 解析成功后系统会缓存，后续请求很快。所以这里放宽到 5s，
 * 慢的只是首次。
 */
const TIMEOUT_MS = 5_000;

/**
 * 把抽象命令翻译成具体的 HTTP 请求。
 *
 * 单独抽出来是为了可测：不依赖网络也能验证"命令 → URL"的映射是否正确。
 */
export function commandToRequest(
  baseUrl: string,
  command: DeviceCommand,
): { url: string; method: "GET" } {
  const base = baseUrl.replace(/\/$/, "");
  switch (command.type) {
    case "ui":
      return { url: `${base}/ui?mode=${encodeURIComponent(command.mode)}`, method: "GET" };
    case "speech": {
      // 固件没有 /speech 端点；草稿文本走 /draft?text=，
      // 固件自己按 6 行 × 18 字折行（efontCN_16 实测），分页因此不再需要。
      // 保留 page 字段只为不破坏既有调用方，实际不下发。
      return {
        url: `${base}/draft?text=${encodeURIComponent(command.text)}`,
        method: "GET",
      };
    }
    case "emotion":
      return { url: `${base}/face?expr=${encodeURIComponent(command.emotion)}`, method: "GET" };
    case "look": {
      const speed = command.speed ?? 300;
      return {
        url: `${base}/servo?yaw=${command.yaw}&pitch=${command.pitch}&speed=${speed}`,
        method: "GET",
      };
    }
    case "record.start":
      return { url: `${base}/record?start=1`, method: "GET" };
    case "record.stop":
      return { url: `${base}/record?stop=1`, method: "GET" };
    default: {
      // 穷尽性保护：新增 DeviceCommand 分支却忘了在这里处理时，编译期报错
      const never: never = command;
      throw new Error(`未支持的命令: ${JSON.stringify(never)}`);
    }
  }
}

/** 下发一条命令到设备 */
export async function dispatch(
  baseUrl: string,
  command: DeviceCommand,
  fetchImpl: typeof fetch = fetch,
): Promise<DispatchResult> {
  const { url, method } = commandToRequest(baseUrl, command);
  try {
    const r = await fetchImpl(url, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await r.text();
    if (!r.ok) {
      return { ok: false, reason: `HTTP ${r.status}`, body: text.slice(0, 200) };
    }
    return { ok: true, body: text.slice(0, 200) };
  } catch (e) {
    const name = (e as Error).name;
    const reason = name === "TimeoutError" || name === "AbortError" ? "设备响应超时" : "设备不可达";
    return { ok: false, reason };
  }
}

/** 组合命令：切 UI + 设表情，一次下发。返回第一个失败的结果 */
export async function dispatchAll(
  baseUrl: string,
  commands: DeviceCommand[],
  fetchImpl: typeof fetch = fetch,
): Promise<DispatchResult> {
  for (const command of commands) {
    const r = await dispatch(baseUrl, command, fetchImpl);
    if (!r.ok) return r;
  }
  return { ok: true };
}

/** 便捷封装：让设备进入某个 UI 状态 */
export function uiCommand(mode: "idle" | "recording" | "draft"): DeviceCommand {
  return { type: "ui", mode };
}

/** 便捷封装：显示草稿 */
export function speechCommand(text: string, page = 0): DeviceCommand {
  return { type: "speech", text, page };
}

/** 便捷封装：设表情 */
export function emotionCommand(emotion: DeviceEmotion): DeviceCommand {
  return { type: "emotion", emotion };
}

/** 拉取录音的结果 */
export type FetchRecordingResult =
  | { ok: true; wav: Buffer; contentType: string }
  | { ok: false; reason: string };

/**
 * 从设备取回录音。
 *
 * 为什么是"主机来拉"而不是"设备推上来"：
 * 固件把录音留在 PSRAM 缓冲里，等主机 GET /record?stop=1 时一次性返回 WAV。
 * ESP32 上主动上传要额外占一份缓冲，而拉取只需要一次短连接，更省资源。
 * 因此这条链路必须由主机发起，不能等设备 POST。
 *
 * 结束采样、等待首包和传输分开计时。固件发送后清空缓冲，不重放已送达的 stop。
 */
export async function fetchRecording(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 22_000,
  idleMs = 8_000,
): Promise<FetchRecordingResult> {
  const url = baseUrl.replace(/\/$/, "") + "/record?stop=1";
  const controller = new AbortController();
  const started = Date.now();
  let received = 0;
  let expected = 0;
  let headers = false;
  let timer: ReturnType<typeof setTimeout>;
  const arm = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), ms);
  };
  const limit = setTimeout(() => controller.abort(), timeoutMs);
  arm(10_000);
  try {
    const request = () => fetchImpl(url, {
      method: "GET", signal: controller.signal, headers: { Connection: "close" },
      redirect: "error",
    });
    const r = await request().catch(async error => {
      // 只重试明确未建立 TCP 连接的错误，超时、断流或已收到响应时不重试。
      if (!["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"].includes(error?.cause?.code))
        throw error;
      await new Promise(resolve => setTimeout(resolve, 300));
      controller.signal.throwIfAborted();
      return request();
    });
    headers = true;
    if (!r.ok) {
      await r.body?.cancel();
      return { ok: false, reason: `设备返回 HTTP ${r.status}` };
    }
    expected = Number(r.headers.get("content-length")) || 0;
    const reader = r.body?.getReader();
    const chunks: Uint8Array[] = [];
    if (reader) {
      arm(idleMs);
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        received += value.length;
        if (received > 2 * 1024 * 1024) {
          await reader.cancel();
          return {ok:false, reason:"设备录音超过大小限制"};
        }
        chunks.push(value);
        arm(idleMs);
      }
    }
    if (expected && received !== expected) return {ok:false, reason:"录音传输不完整，请重新录音"};
    if (received <= 44) return {ok:false, reason:"没有录到声音"};
    return {ok:true, wav:Buffer.concat(chunks), contentType:r.headers.get("content-type") ?? "audio/wav"};
  } catch (error) {
    const timeout = controller.signal.aborted || ["TimeoutError","AbortError"].includes((error as Error).name);
    const reason = headers
      ? (timeout ? "录音传输超时" : "录音传输中断")
      : (timeout ? "等待机器人返回录音超时" : "设备不可达");
    console.warn("[record]", {reason, elapsedMs:Date.now()-started, received, expected});
    return {ok:false, reason};
  } finally {
    clearTimeout(timer!);
    clearTimeout(limit);
  }
}

/**
 * 放弃当前录音（用户中途取消，或主机处理失败需要清空设备缓冲）。
 * 失败不影响后续流程，所以只返回布尔。
 */
export async function cancelRecording(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const base = baseUrl.replace(/\/$/, "");
  try {
    const r = await fetchImpl(`${base}/record?cancel=1`, {
      method: "GET",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * 查询设备当前是否在录音。
 * 用于处理"主机重启过、不知道设备处于什么状态"的情况。
 */
export async function queryRecordingState(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ recording: boolean; elapsedMs: number; joined?: boolean } | null> {
  const base = baseUrl.replace(/\/$/, "");
  try {
    const r = await fetchImpl(`${base}/record`, {
      method: "GET",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { joined?: boolean; recording?: boolean; elapsed_ms?: number };
    if(typeof j.recording !== "boolean")return null;
    return { ...(typeof j.joined === "boolean" ? {joined:j.joined} : {}), recording: j.recording, elapsedMs: j.elapsed_ms ?? 0 };
  } catch {
    return null;
  }
}
