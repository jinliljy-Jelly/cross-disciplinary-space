/**
 * 设备路由 —— 设备与网页之间的唯一通道
 *
 * 端点一览：
 *   POST /api/v1/devices/:id/register      设备开机/重连时上报自己（含 baseUrl）
 *   POST /api/v1/devices/callback          设备上报事件（点击、录音开始/结束）
 *   POST /api/v1/devices/:id/audio         设备上传录音（单独 bodyLimit，见下）
 *   GET  /api/v1/devices                   网页查设备列表与状态
 *   GET  /api/v1/devices/stream            WebSocket，网页订阅状态与事件
 *   POST /api/v1/devices/:id/command       主机主动下发命令（表情、转头、UI）
 *   POST /api/v1/devices/:id/draft         主机给某台设备推 agent 草稿
 *
 * 两个关键设计：
 * 1. **录音上传单独一条路由**。全局 bodyLimit 是 200KB，而 15 秒 WAV 约 480KB，
 *    必须在路由级放大限制，否则会 413。不要改全局限制，会影响其他接口。
 * 2. **草稿只推给指定设备**。agent 生成的话若广播给两台，对方会提前看到
 *    还没发出去的发言，破坏讨论语义（设计文档 4.4）。
 */

import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { DeviceRegistry, type IncomingEvent } from "./registry";
import { dispatch, emotionCommand, speechCommand, uiCommand } from "./client";
import { inspectWav, isTooLong, isTooShort } from "./audio";
import { engineFromEnv, type AsrEngine } from "./asr";
import { RECORD_MAX_BYTES, type DeviceEventType } from "../../src/devices/protocol";

/** 录音上传的上限：按协议推算的体积再留 20% 余量 */
const AUDIO_BODY_LIMIT = Math.ceil(RECORD_MAX_BYTES * 1.2);

/** 回调体。eventId 可选——老固件可能不带，服务端兜底生成以保持幂等 */
const callbackBody = z.object({
  event: z.enum([
    "record.start",
    "record.end",
    "record.cancel",
    "draft.send",
    "draft.edit",
    "draft.nextPage",
    "agent.request",
  ]),
  deviceId: z.string().min(1).max(64),
  eventId: z.string().min(1).max(128).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

const registerBody = z.object({
  baseUrl: z.string().url(),
  memberId: z.string().min(1).max(64),
});

/** 登记键，用于让网页知道某条事件属于哪个成员 */
export interface DevicesOptions {
  /** 注入的 ASR 引擎；不传则按环境变量决定 */
  asr?: AsrEngine;
  /** 注入的 registry；不传则新建（测试可传入预置状态的实例） */
  registry?: DeviceRegistry;
  /** 注入的 fetch，测试用于拦截下发请求 */
  fetchImpl?: typeof fetch;
  /** 主机收到识别结果后的回调（把文字回填到网页 draft） */
  onTranscript?: (input: {
    deviceId: string;
    memberId: string;
    text: string;
    durationMs: number;
  }) => void;
  /** 主机收到语义事件后的回调（送进 DeviceEventBus / 广播给网页） */
  onEvent?: (e: IncomingEvent & { memberId: string }) => void;
}

/** 已注册的 WebSocket 连接（网页侧） */
type WsLike = {
  send: (data: string) => void;
  readyState: number;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
};

export async function registerDevices(app: FastifyInstance, opts: DevicesOptions = {}) {
  // fastify 通过装饰器共享实例，避免同进程内重复注册
  const registry = opts.registry ?? new DeviceRegistry();
  const asr = opts.asr ?? engineFromEnv();
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sockets = new Set<WsLike>();

  // 广播：registry 的任何状态变化都推给所有网页连接
  registry.subscribe((message) => {
    const data = JSON.stringify(message);
    for (const ws of sockets) {
      try {
        ws.send(data);
      } catch {
        sockets.delete(ws);
      }
    }
  });

  // 定时清理离线设备（每 10 秒扫一次）
  const sweeper = setInterval(() => registry.sweep(), 10_000);
  // 不让这个定时器拖住进程退出（测试里尤其重要）
  sweeper.unref?.();

  app.addHook("onClose", async () => {
    clearInterval(sweeper);
    // 关闭所有网页连接，避免测试进程挂住
    for (const ws of sockets) {
      try {
        ws.send(JSON.stringify({ kind: "close" }));
      } catch {
        /* 忽略 */
      }
    }
    sockets.clear();
  });

  // ───────────────────────── 设备注册 ─────────────────────────

  app.post("/api/v1/devices/:id/register", async (req, res) => {
    const parsed = registerBody.safeParse(req.body);
    if (!parsed.success) return res.code(400).send({ error: "注册信息格式不正确" });
    const id = (req.params as { id: string }).id;
    const record = registry.register({
      id,
      baseUrl: parsed.data.baseUrl,
      memberId: parsed.data.memberId,
    });
    return { ok: true, device: record };
  });

  // ───────────────────────── 设备回调 ─────────────────────────

  app.post("/api/v1/devices/callback", async (req, res) => {
    const parsed = callbackBody.safeParse(req.body);
    if (!parsed.success) return res.code(400).send({ error: "事件格式不正确" });
    const body = parsed.data;

    const device = registry.get(body.deviceId);
    if (!device) return res.code(404).send({ error: "设备未注册" });

    // 录音软锁：别的设备正在录音时，拒绝这次的开始请求
    if (body.event === "record.start" && !registry.acquireLock(body.deviceId)) {
      const owner = registry.recordingOwner();
      return res.code(409).send({
        error: "对方正在说话，请稍候",
        lockedBy: owner,
      });
    }

    const event: IncomingEvent = {
      // 缺 eventId 时用 deviceId+事件+时间戳兜底，仍能防住同一次点击的重发
      eventId: body.eventId ?? `${body.deviceId}:${body.event}:${Date.now()}`,
      event: body.event as DeviceEventType,
      deviceId: body.deviceId,
      payload: body.payload,
    };

    // receive 返回 false 表示重复事件，直接 200 吞掉（幂等）
    const accepted = registry.receive(event);
    opts.onEvent?.({ ...event, memberId: device.memberId });

    // 录音/放弃时释放锁
    if (body.event === "record.end" || body.event === "record.cancel") {
      registry.releaseLock(body.deviceId);
    }

    return { ok: true, accepted };
  });

  // ───────────────────────── 录音上传 ─────────────────────────
  //
  // 单独注册 bodyLimit：全局是 200KB，装不下 15 秒录音。
  // 这里用 routeOptions 覆盖，不影响其他接口。

  // Fastify 默认只认识 JSON/文本。设备直接 POST 二进制 WAV 时
  // 会因缺少对应解析器而返回 415，所以这里补一个"原样保留"的解析器。
  // 只注册两种音频 MIME，避免把任意 content-type 都当二进制收下。
  for (const mime of ["audio/wav", "audio/x-wav", "application/octet-stream"]) {
    app.addContentTypeParser(mime, { parseAs: "buffer" }, (_req, body, done) => {
      done(null, body);
    });
  }

  app.post(
    "/api/v1/devices/:id/audio",
    { bodyLimit: AUDIO_BODY_LIMIT },
    async (req, res) => {
      const id = (req.params as { id: string }).id;
      const device = registry.get(id);
      if (!device) return res.code(404).send({ error: "设备未注册" });

      // 可接受两种上传方式：
      //   1. 原始二进制（Content-Type: audio/wav）—— 推荐，省掉 base64 的 33% 膨胀
      //   2. JSON { audio: base64 } —— 老固件兼容
      const wav = extractWav(req);
      if (!wav) return res.code(400).send({ error: "没有收到音频数据" });

      const inspected = inspectWav(wav);
      if (!inspected.ok) {
        return res.code(400).send({ error: "音频格式不符合要求", detail: inspected.error });
      }
      if (isTooShort(inspected.info)) {
        return res.code(400).send({ error: "录音太短，请按住说完再松手" });
      }
      if (isTooLong(inspected.info)) {
        return res.code(400).send({ error: "录音超过时长上限" });
      }

      if (!asr.available()) {
        return res.code(503).send({
          error: "语音识别尚未配置，可先用文字输入",
          engine: asr.name,
        });
      }

      const result = await asr.transcribe(wav, { language: "zh" });
      if (!result.ok || !result.transcript) {
        return res.code(422).send({
          error: result.message ?? "没听清，再说一次",
          reason: result.error,
        });
      }

      const text = result.transcript.text;
      // 回填网页 draft：走调用方注入的回调，避免设备层直接耦合业务状态
      opts.onTranscript?.({
        deviceId: id,
        memberId: device.memberId,
        text,
        durationMs: inspected.info.durationMs,
      });

      return {
        ok: true,
        text,
        durationMs: inspected.info.durationMs,
        elapsedMs: result.transcript.elapsedMs,
      };
    },
  );

  // ───────────────────────── 查询与订阅 ─────────────────────────

  app.get("/api/v1/devices", async () => ({
    devices: registry.list(),
    recordingDeviceId: registry.recordingOwner(),
    asr: { engine: asr.name, available: asr.available() },
  }));

  // WebSocket 端点。这里只把连接登记进 sockets 集合，真正的升级握手
  // 交给 @fastify/websocket（若已注册）。未注册时降级为普通 GET：
  // 返回当前快照，网页改走轮询。这样设备层不强依赖额外插件。
  app.get("/api/v1/devices/stream", async (req, res) => {
    const upgrade = (req as unknown as { raw: { headers: { upgrade?: string } } }).raw?.headers?.upgrade;
    if (upgrade !== "websocket") {
      // 无升级头：当作快照接口，方便 curl 调试与轮询降级
      return { devices: registry.list(), recordingDeviceId: registry.recordingOwner(), fallback: true };
    }
    // 有升级头但没有 ws 支持：明确返回 501，好过让连接静默挂死
    return res.code(501).send({ error: "实时推送未启用，请改用 GET /api/v1/devices 轮询" });
  });

  /**
   * 把一条 WebSocket 连接接入广播。由 @fastify/websocket 的 handler 调用，
   * 测试里也可以直接塞一个假的 ws 对象来验证广播。
   */
  function attachSocket(ws: WsLike): () => void {
    sockets.add(ws);
    // 连上先发一次全量快照，网页不用再单独拉一次
    try {
      ws.send(
        JSON.stringify({
          kind: "snapshot",
          devices: registry.list(),
          recordingDeviceId: registry.recordingOwner(),
        }),
      );
    } catch {
      /* 忽略 */
    }
    return () => {
      sockets.delete(ws);
    };
  }

  // ───────────────────────── 主机下发 ─────────────────────────

  app.post("/api/v1/devices/:id/command", async (req, res) => {
    const id = (req.params as { id: string }).id;
    const device = registry.get(id);
    if (!device) return res.code(404).send({ error: "设备未注册" });

    const body = req.body as { type?: string; text?: string; emotion?: string; yaw?: number; pitch?: number };
    let command;
    switch (body?.type) {
      case "ui":
        command = uiCommand((body as { mode: "idle" | "recording" | "draft" }).mode);
        break;
      case "speech":
        command = speechCommand(body.text ?? "");
        break;
      case "emotion":
        command = emotionCommand((body.emotion ?? "neutral") as Parameters<typeof emotionCommand>[0]);
        break;
      default:
        return res.code(400).send({ error: "未知命令" });
    }

    if (!device.online) {
      // 离线设备不下发，但仍告诉调用方原因
      return res.code(409).send({ error: "设备离线" });
    }

    const r = await dispatch(device.baseUrl, command, fetchImpl);
    if (!r.ok) return res.code(502).send({ error: r.reason ?? "下发失败", detail: r.body });
    return { ok: true };
  });

  /**
   * 推 agent 草稿到指定设备（设计文档 4.4：只推给发送者那一台）
   *
   * 分页在这一层完成：按 6 行 × 18 字切页，设备侧只负责显示某一页。
   * 这样设备固件不需要处理中文断行，逻辑集中在主机。
   */
  app.post("/api/v1/devices/:id/draft", async (req, res) => {
    const id = (req.params as { id: string }).id;
    const device = registry.get(id);
    if (!device) return res.code(404).send({ error: "设备未注册" });

    const body = req.body as { text?: string };
    const text = (body?.text ?? "").trim();
    if (!text) return res.code(400).send({ error: "草稿内容为空" });
    if (!device.online) return res.code(409).send({ error: "设备离线" });

    const pages = paginate(text);
    registry.setUiMode(id, "draft");
    registry.setEmotion(id, "doubt");

    // 先切 UI 再显示第一页
    const first = await dispatch(device.baseUrl, uiCommand("draft"), fetchImpl);
    if (!first.ok) return res.code(502).send({ error: first.reason ?? "下发失败" });
    const shown = await dispatch(device.baseUrl, speechCommand(pages[0], 0), fetchImpl);
    if (!shown.ok) return res.code(502).send({ error: shown.reason ?? "下发失败" });

    return { ok: true, pages, total: pages.length };
  });

  return { registry, asr, sockets, attachSocket };
}

/**
 * 中文草稿分页。
 *
 * 依据屏幕实测：320px 宽、16px 中文字体，每行约 18 字；正文区 130px，
 * 行高 20px，可放 6 行 → 每页约 108 字。
 *
 * 优先在标点处断行，避免把词切开；找不到标点才硬切。
 */
export const PAGE_LINES = 6;
export const LINE_CHARS = 18;
const BREAK_CHARS = "。！？；，、,.!?;:）)」』";

export function paginate(text: string, lineChars = LINE_CHARS, lines = PAGE_LINES): string[] {
  const perPage = lineChars * lines;
  const pages: string[] = [];
  let rest = text;

  while (rest.length > perPage) {
    // 在 perPage 附近往回找一个标点作为断点
    let cut = -1;
    for (let i = perPage; i > perPage - lineChars; i--) {
      if (i < rest.length && BREAK_CHARS.includes(rest[i - 1])) {
        cut = i;
        break;
      }
    }
    if (cut <= 0) cut = perPage;
    pages.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest.length > 0) pages.push(rest);
  return pages.length > 0 ? pages : [""];
}

/** 从请求里取出 WAV 二进制 */
function extractWav(req: FastifyRequest): Buffer | null {
  const ct = req.headers["content-type"] ?? "";

  // 方式 1：裸二进制
  if (req.body instanceof Buffer) return req.body;
  if (Buffer.isBuffer(req.body)) return req.body;

  // 方式 2：JSON base64
  if (ct.includes("application/json")) {
    const body = req.body as { audio?: string } | undefined;
    if (typeof body?.audio === "string") {
      try {
        return Buffer.from(body.audio, "base64");
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** 供测试构造一条合法回调 */
export function makeEvent(deviceId: string, event: DeviceEventType, payload?: Record<string, unknown>): IncomingEvent {
  return { eventId: randomUUID(), event, deviceId, payload };
}
