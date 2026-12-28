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

import fastifyWebsocket from "@fastify/websocket";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { StudentSessions } from "./studentSessions";
import { randomUUID } from "node:crypto";
import { DeviceRegistry, type IncomingEvent } from "./registry";
import { dispatch, emotionCommand, speechCommand, uiCommand } from "./client";
import { inspectWav, isTooLong, isTooShort } from "./audio";
import { engineFromEnv, type AsrEngine } from "./asr";
import {
  parseFirmwareTouch,
  modeFromFirmware,
  type RecordPipeline,
} from "./pipeline";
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
  /**
   * 由来源 IP 推断是哪台设备。默认按最后一段：.110 → stu-a，.111 → stu-b。
   * 换网段或想用别的命名规则时注入这个函数即可。
   */
  resolveDeviceId?: (ip: string) => string | null;
  /**
   * 录音闭环。传入后，收到 record.end 会自动去取 WAV、转写、把草稿推回屏幕。
   * 不传则只上报事件，由调用方自己处理（测试里常用）。
   */
  pipeline?: RecordPipeline;
  /**
   * 额外要广播给网页的消息（转录结果等）。
   * 传入一个接收函数，registerDevices 启动时会把内部广播器交给它，
   * 调用方此后就能往所有 WebSocket 连接推消息。
   */
  onBroadcast?: (fn: (msg: Record<string, unknown>) => void) => void;
}

/**
 * 默认 IP → 设备映射。与固件自动分配的地址对应。
 *
 * 固件开机时先探测 .110，被占就退到 .111，所以：
 *   .110 → stu-a（先开机的那台）
 *   .111 → stu-b（后开机的那台）
 * 回环地址映射到 stu-a，是为了本机联调时能用脚本模拟设备；
 * 生产环境设备不会从 127.0.0.1 发请求，不存在混淆。
 */
export function defaultDeviceIdForIp(ip: string): string | null {
  const last = ip.split(".").pop() ?? "";
  if (last === "110") return "stu-a";
  if (last === "111") return "stu-b";
  if (ip === "127.0.0.1" || ip === "localhost") return "stu-a";
  return null;
}

/**
 * 设备的 mDNS 名字。固件里按探测结果广播 stackchan-a / stackchan-b。
 *
 * 用这个名字而不是写死 IP，是为了换电脑、换热点后不用改配置——
 * 只要两台机器人和电脑在同一个热点下就能找到。
 */
export const DEVICE_MDNS: Record<string, string> = {
  "stu-a": "stackchan-a.local",
  "stu-b": "stackchan-b.local",
};

/** 设备的默认 IP，作为 mDNS 解析失败时的兜底 */
export const DEVICE_FALLBACK_IP: Record<string, string> = {
  "stu-a": "192.168.137.110",
  "stu-b": "192.168.137.111",
};

/**
 * 把请求来源规整成 IPv4。
 * Fastify 在双栈监听时会给出 `::ffff:192.168.137.110` 或 `::1`。
 */
export function normalizeIp(ip: string): string {
  const v = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  return v === "::1" ? "127.0.0.1" : v;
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
  const sessions = new StudentSessions(registry, fetchImpl, paginate);

  /**
   * 每台设备上一次「Agent」的时间戳，用来跨标签页去重。
   *
   * 学生连点、或网页开着多个标签页时，同一次点击会被多次处理：
   * 网页侧的去重集合只在单个标签页内有效，多开的标签页会各自生成、
   * 各自推草稿，屏幕上几段文字互相覆盖。这个窗口保证只放行一次。
   */
  const agentRequests = new Map<string, number>();
  const AGENT_REQUEST_DEDUPE_MS = 4000;

  /**
   * 每台设备上当前显示的草稿，等学生点「发送」确认。
   *
   * 设备的 draft.send 事件不带正文，所以"要发什么"必须有个地方记着。
   * 记在服务端而不是网页：网页刷新后内存记录就没了，学生再点发送
   * 网页不知道该发什么。放这里则与标签页、刷新都无关。
   */
  const latestDrafts = new Map<string, { memberId: string; text: string }>();

  /**
   * 取请求来源的真实 IP。
   *
   * 设备的请求经 7070/7072 的转发桥进来，源地址一律是 127.0.0.1，
   * 真实 IP 放在 X-Forwarded-For 里。主服务默认不信任这个头，
   * 所以这里显式读它——但只在内网场景使用，不对外网暴露。
   * Fastify 没开 trustProxy 时 req.ip 是直连地址，头由我们自己解析。
   */
  function clientIp(req: FastifyRequest): string {
    const xff = req.headers["x-forwarded-for"];
    const raw = Array.isArray(xff) ? xff[0] : xff;
    const first = raw?.split(",")[0]?.trim();
    return normalizeIp(first || req.ip);
  }

  /**
   * 两个入口（固件原生 /touch 与标准 /callback）共用的事件后处理。
   *
   * 录音闭环只在这里触发一次，避免两个端点各写一份导致行为分叉。
   * 闭环是"火后不管"的：取 WAV + 转写可能十几秒，不能阻塞设备回调，
   * 否则固件等 HTTP 响应的这段时间里界面是卡住的。
   */
  async function handleEvent(deviceId: string, event: DeviceEventType): Promise<void> {
    if (event === "record.end") {
      registry.releaseLock(deviceId);
      if (opts.pipeline) {
        const result = opts.pipeline.handleRecordEnd(deviceId);
        void sessions.transcribe(deviceId, result);
        void result.catch(() => {
          /* 闭环内部已通过 onFailure 上报，这里只防未捕获拒绝 */
        });
      }
      return;
    }
    // 学生没想好要说什么，点了「Agent」：让 agent 结合他的知识与讨论上下文
    // 生成一段发言，推到屏幕上由他确认。与录音路并列，终点相同。
    // 产物只是一份草稿——方向不对可以退回录音用自己的话说。
    if (event === "agent.request") {
      // 旧版管线的回调也按设备去重。
      const now = Date.now();
      const last = agentRequests.get(deviceId) ?? 0;
      if (now - last < AGENT_REQUEST_DEDUPE_MS) return;
      agentRequests.set(deviceId, now);
      opts.pipeline?.notifyAgentRequest(deviceId);
      return;
    }
    // 学生在机器人上确认了草稿：让他回到待机。
    //
    // 正文不在这里广播——它已经在 handleFirmwareTouch 里并进 payload，
    // 由 opts.onEvent 那条既有通路带给网页。这里只管把设备状态收回待机。
    if (event === "draft.send") {
      registry.setUiMode(deviceId, "idle");
      return;
    }
    if (event === "record.cancel") {
      registry.releaseLock(deviceId);
    }
  }

  // 广播：registry 的任何状态变化都推给所有网页连接
  registry.subscribe((message) => {
    if (message.kind === "device.state") {
      const {id, joined, online} = message.device;
      if (joined === false) {
        latestDrafts.delete(id);
        sessions.leave(id);
      }
      sessions.connectivity(id, online && joined !== false);
    }
    if (message.kind === "device.event") {
      if (message.event === "record.start" || message.event === "agent.request")
        latestDrafts.delete(message.deviceId);
      sessions.deviceEvent(message.deviceId, message.event);
    }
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
  const sweeper = setInterval(() => {
    registry.sweep();
    sessions.sweep();
  }, 10_000);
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

    // baseUrl 可以只写主机名（stackchan-a / stackchan.local），
    // 由这里补全成 http:// 形式。换热点、换电脑时不用重新注册。
    let baseUrl = parsed.data.baseUrl.trim().replace(/\/$/, "");
    if (!/^https?:\/\//i.test(baseUrl)) baseUrl = `http://${baseUrl}`;

    const record = registry.register({
      id,
      baseUrl,
      memberId: parsed.data.memberId,
    });
    return { ok: true, device: record };
  });

  /**
   * 一键按固件约定注册两台机器人。
   *
   * 固件开机时探测 .110，被占就退到 .111，所以只要两台都在线，
   * 用 mDNS 名字注册是最稳的：不依赖具体 IP，换电脑也不影响。
   *
   * 但 Windows 上的 mDNS 解析经常不可用（`stackchan-a.local` 直接
   * 报「不知道这样的主机」），所以允许用环境变量覆盖成固定 IP：
   *   DEVICE_IP_STU_A=192.168.137.110
   *   DEVICE_IP_STU_B=192.168.137.111
   * 配了哪个就用哪个，没配的走 mDNS。
   */
  app.post("/api/v1/devices/register-defaults", async () => {
    const created = [];
    const overrides: Record<string, string | undefined> = {
      "stu-a": process.env.DEVICE_IP_STU_A,
      "stu-b": process.env.DEVICE_IP_STU_B,
    };
    for (const [id, host] of Object.entries(DEVICE_MDNS)) {
      const memberId = id === "stu-a" ? "chen" : "lin";
      const ip = overrides[id]?.trim();
      const record = registry.register({
        id,
        baseUrl: ip ? `http://${ip}` : `http://${host}`,
        memberId,
      });
      created.push(record);
    }
    return { ok: true, devices: created };
  });

  // ───────────────────────── 设备回调 ─────────────────────────

  /**
   * 固件原生回调节点。
   *
   * 固件（openapi-fw.ino 的 notifyEvent）写死的是：
   *   POST http://192.168.137.1:7070/touch
   *   {"event":"touch","type":"record.end","x":183,"y":209,"mode":1}
   *
   * 三个与主机侧约定不同的地方，必须照固件来，而不是让固件迁就主机：
   *   1. **路径是 /touch**，没有版本前缀
   *   2. **端口 7070**（CALLBACK_HOST 的 7070），不是服务的 3001
   *   3. **没有 deviceId**——设备不知道自己被主机叫成什么
   *
   * 因此这里：路径用 /touch 原样接收；deviceId 按来源 IP 反查；
   * 7070 到 3001 的转发由 registerFirmwareCallbackProxy 处理（见下）。
   *
   * 同时保留 /api/v1/devices/touch 作为等价入口，便于调试和未来固件升级。
   */
  const handleFirmwareTouch = async (
    req: FastifyRequest,
    res: FastifyReply,
  ): Promise<unknown> => {
    const touch = parseFirmwareTouch(req.body);
    if (!touch) return res.code(400).send({ error: "无法解析触摸数据" });

    const ip = clientIp(req);
    const deviceId = opts.resolveDeviceId?.(ip) ?? defaultDeviceIdForIp(ip);
    const device = deviceId ? registry.get(deviceId) : undefined;

    if (!device) {
      return res.code(404).send({
        error: "未匹配到设备，请先注册或检查来源 IP 映射",
        ip,
        hint: "设备的静态 IP 最后一段应为 110(stu-a) 或 111(stu-b)",
      });
    }

    // 固件上报的 mode 同步进 registry，让网页看到的在线状态与实际一致
    const observedMode = modeFromFirmware(touch.mode);
    if (observedMode) registry.setUiMode(device.id, observedMode);
    // 收到任何事件都算心跳，避免设备还在用但被判离线
    registry.heartbeat(device.id);

    const event = (touch.type === "record.full" ? "record.end" : touch.type) as DeviceEventType;
    const payload: Record<string, unknown> = { x: touch.x, y: touch.y, mode: touch.mode };

    // 学生点了「发送」：把待确认草稿的正文一并带出去。
    //
    // 固件只回传按钮名。优先核对发言会话，兼容原有 POST /draft 的客户端。
    if (event === "draft.send") {
      const draft = sessions.confirmDevice(device.id) ?? latestDrafts.get(device.id);
      if (!draft) {
        // 服务重启过、或设备上还留着旧草稿。不猜内容，让网页明确提示。
        return res.code(409).send({ error: "这台设备上没有待确认的草稿，请重新生成" });
      }
      latestDrafts.delete(device.id);
      payload.text = draft.text;
    }

    // 幂等：同一次点击可能因重试被发两次。
    // 固件不带 eventId，用 坐标 + 1 秒时间窗 兜底，足以滤掉重发。
    const accepted = registry.receive({
      eventId: `${device.id}:${event}:${touch.x}:${touch.y}:${Math.floor(Date.now() / 1000)}`,
      event,
      deviceId: device.id,
      payload,
    });

    if (accepted) {
      opts.onEvent?.({ eventId: "", event, deviceId: device.id, memberId: device.memberId, payload });
      await handleEvent(device.id, event);
    }

    return { ok: true, accepted };
  };

  app.post("/touch", handleFirmwareTouch);
  app.post("/api/v1/devices/touch", handleFirmwareTouch);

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

    if (body.event === "draft.send") {
      const draft = sessions.confirmDevice(body.deviceId) ?? latestDrafts.get(body.deviceId);
      if (!draft) return res.code(409).send({ error: "没有待确认的草稿" });
      latestDrafts.delete(body.deviceId);
      body.payload = { text: draft.text };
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
    if (!accepted) return { ok: true, accepted };
    opts.onEvent?.({ ...event, memberId: device.memberId });

    await handleEvent(body.deviceId, body.event as DeviceEventType);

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

  // 浏览器录音与设备共用 WAV 校验和 ASR，浏览器结果只交给发起页。
  async function transcribe(req: FastifyRequest, res: FastifyReply, id?: string) {
    const device = id ? registry.get(id) : undefined;
    if (id && !device) return res.code(404).send({ error: "设备未注册" });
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
    if (device && id) opts.onTranscript?.({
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
  }

  app.post("/api/v1/voice/transcribe", { bodyLimit: AUDIO_BODY_LIMIT },
    (req, res) => transcribe(req, res));
  app.post("/api/v1/devices/:id/audio", { bodyLimit: AUDIO_BODY_LIMIT },
    (req, res) => transcribe(req, res, (req.params as { id: string }).id));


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
   * 真正的 WebSocket 路由。
   *
   * 单独包一个 plugin 作用域再注册，是为了让 @fastify/websocket 只在
   * 这里生效——它会给外层实例加路由级钩子，放在根作用域会影响静态资源。
   */
  await app.register(async (scope) => {
    await scope.register(fastifyWebsocket);
    scope.get("/api/v1/devices/ws", { websocket: true }, (conn) => {
      // @fastify/websocket v11 直接把 socket 交给 handler（不再有 .socket）
      const ws = conn as unknown as WsLike;
      const detach = attachSocket(ws);
      ws.on("message", (data) => sessions.receive(ws, String(data)));
      ws.on("close", () => detach());
      ws.on("error", () => detach());
    });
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
      sessions.detach(ws);
      sockets.delete(ws);
    };
  }

  /**
   * 把一条消息推给所有已连接的网页。
   *
   * 发不动（连接已断、半关闭）就从集合里摘掉，避免每次广播都
   * 在一个死连接上抛异常。单条失败不影响其他连接。
   */
  function broadcast(msg: Record<string, unknown>): void {
    const payload = JSON.stringify(msg);
    for (const ws of sockets) {
      try {
        ws.send(payload);
      } catch {
        sockets.delete(ws);
      }
    }
  }

  // 把广播器交回给调用方（server/index.ts 的 pipeline 回调要用）。
  opts.onBroadcast?.(broadcast);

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
    // 不查 device.online：那是"30 秒内有心跳"的惰性标记。
    // 学生点了「Agent」正盯着屏幕，从点击到网页生成完可能要十几秒，
    // 这期间 online 早过期了，但设备当然还活着。真实可达性由下面的
    // dispatch 判断——连不上会返回 502，那才是准确的信号。
    if (!device.baseUrl) return res.code(409).send({ error: "设备未登记地址" });

    const pages = paginate(text);
    registry.setUiMode(id, "draft");
    registry.setEmotion(id, "doubt");

    // 先切 UI 再显示第一页
    const first = await dispatch(device.baseUrl, uiCommand("draft"), fetchImpl);
    if (!first.ok) return res.code(502).send({ error: first.reason ?? "下发失败" });
    const shown = await dispatch(device.baseUrl, speechCommand(pages[0], 0), fetchImpl);
    if (!shown.ok) return res.code(502).send({ error: shown.reason ?? "下发失败" });

    // 记下"这台设备上此刻显示的是哪段草稿"，等学生确认。
    //
    // 存在服务端而不是网页里，是因为：网页一刷新，内存里的记录就没了，
    // 学生再点「发送」时网页不知道要发什么，只能静默跳过——看起来就是
    // "点了发送没反应"。放在这里则与标签页、刷新都无关。
    latestDrafts.set(id, { memberId: device.memberId, text });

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
