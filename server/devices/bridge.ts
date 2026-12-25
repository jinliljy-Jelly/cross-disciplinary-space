/**
 * 固件回调端口桥 —— 7070 / 7072 → 主服务
 *
 * 为什么需要它：
 * 固件的 notifyEvent() / notifyCallback() 写死了回调地址：
 *
 *   Host: 192.168.137.1      （config.h 的 CALLBACK_HOST）
 *   POST /touch
 *   端口 7070 —— 头顶触摸传感器（shake / pet / tap）
 *   端口 7072 —— 屏幕按钮（record.start / record.end / draft.send …）
 *
 * **屏幕点击走的是 7072，不是 7070**。这一点很容易看错：
 *   844  notifyEvent(table[i].name, VOICE_PORT, px, py);
 *   849  notifyEvent("screen_tap",       VOICE_PORT, px, py);
 *
 * 这些值都编进固件里，改一次就要重刷每一台机器。而网页服务在 3001。
 * 所以主机侧起一个极薄的转发：把两个端口都接住，原样转给主服务。
 *
 * 为什么不用 @fastify/http-proxy：
 * 这里只需要转发两三条固定路径、body 最大几 KB，手写更可控，
 * 也避免为一个小功能引入额外依赖和它的重写规则。
 */

import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface BridgeOptions {
  /**
   * 要接听的端口列表。默认 [7070, 7072]：
   * 7070 = 头顶传感器，7072 = 屏幕按钮。
   */
  listenPorts?: number[];
  /** 兼容旧签名：单个端口。给了就覆盖 listenPorts */
  listenPort?: number;
  /** 主服务端口，默认读 PORT 或 3001 */
  targetPort?: number;
  targetHost?: string;
  /** 允许转发的路径前缀。只放行这些，避免变成通用开放代理 */
  allowPaths?: string[];
  /** 单次请求体上限。固件只发几十字节 JSON，4KB 足够 */
  maxBodyBytes?: number;
  /** 日志钩子，测试与调试用 */
  onForward?: (info: { path: string; from: string; port: number; status: number }) => void;
}

/** 固件实际使用的两个回调端口 */
export const DEFAULT_BRIDGE_PORTS = [7070, 7072] as const;

/** 默认只转发设备回调相关路径 */
const DEFAULT_ALLOW = ["/touch", "/api/v1/devices/"];

/**
 * 启动端口桥。返回的 Server 数组（每个端口一个）。
 *
 * 某个端口被占用时**不抛异常**，只把它从结果里去掉：
 * 设备层是可选功能，不该因为 7070 被别的进程占着就让整个服务起不来。
 */
export async function startFirmwareCallbackBridge(
  opts: BridgeOptions = {},
): Promise<Server[]> {
  const ports = opts.listenPort !== undefined ? [opts.listenPort] : (opts.listenPorts ?? [...DEFAULT_BRIDGE_PORTS]);
  const targetPort = opts.targetPort ?? Number(process.env.PORT || 3001);
  const targetHost = opts.targetHost ?? "127.0.0.1";
  const allow = opts.allowPaths ?? DEFAULT_ALLOW;
  const maxBody = opts.maxBodyBytes ?? 4096;

  const servers = await Promise.all(
    ports.map((port) => startOne(port, { targetPort, targetHost, allow, maxBody, onForward: opts.onForward })),
  );
  return servers.filter((s): s is Server => s !== null);
}

function startOne(
  listenPort: number,
  cfg: {
    targetPort: number;
    targetHost: string;
    allow: string[];
    maxBody: number;
    onForward?: BridgeOptions["onForward"];
  },
): Promise<Server | null> {
  const { targetPort, targetHost, allow, maxBody } = cfg;

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = req.url ?? "/";

    // 只放行白名单路径，避免这个端口被当成任意内网跳板
    if (!allow.some((p) => path.startsWith(p))) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "不支持的转发路径", path }));
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let rejected = false;

    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBody) {
        rejected = true;
        res.writeHead(413, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "请求体过大" }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });

    req.on("end", () => {
      if (rejected) return;
      const body = Buffer.concat(chunks);

      const headers: Record<string, string> = {
        // 固件不发 Content-Type 时补上，否则 Fastify 会按 415 拒绝
        "content-type": (req.headers["content-type"] as string) ?? "application/json",
        "content-length": String(body.length),
        // 把设备的真实 IP 带过去。不传的话主服务只会看到 127.0.0.1，
        // 按 IP 识别设备的逻辑就失效了——两台机器会互相冒充。
        "x-forwarded-for": req.socket.remoteAddress ?? "",
      };

      const proxyReq = httpRequest(
        {
          host: targetHost,
          port: targetPort,
          method: req.method ?? "POST",
          path,
          headers,
        },
        (proxyRes: IncomingMessage) => {
          const out: Buffer[] = [];
          proxyRes.on("data", (d: Buffer) => out.push(d));
          proxyRes.on("end", () => {
            const payload = Buffer.concat(out);
            res.writeHead(proxyRes.statusCode ?? 502, {
              "content-type": (proxyRes.headers["content-type"] as string) ?? "application/json",
              "content-length": String(payload.length),
            });
            res.end(payload);
            cfg.onForward?.({
              path,
              from: req.socket.remoteAddress ?? "",
              port: listenPort,
              status: proxyRes.statusCode ?? 0,
            });
          });
        },
      );

      proxyReq.on("error", () => {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "主服务未响应" }));
      });

      proxyReq.end(body);
    });
  });

  return new Promise<Server | null>((resolve) => {
    server.once("error", () => {
      // 端口占用/无权限：安静放弃，不影响主服务
      resolve(null);
    });
    server.listen(listenPort, "0.0.0.0", () => {
      // 固件用的是短连接，但 keep-alive 残留会让测试进程无法退出。
      // 强制关掉空闲连接，并给每个 socket 一个上限，避免泄漏。
      server.keepAliveTimeout = 1_000;
      server.headersTimeout = 2_000;
      resolve(server);
    });
  });
}

/**
 * 关闭桥并强制断开残留连接。
 *
 * Node 的 server.close() 只停止接受新连接，已存在的空闲 keep-alive
 * 连接会让进程挂着不退出——测试里表现为"跑完了但卡住"。
 */
export function closeFirmwareCallbackBridge(servers: Server | Server[]): Promise<void> {
  const list = Array.isArray(servers) ? servers : [servers];
  return Promise.all(
    list.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections?.();
          server.close(() => resolve());
        }),
    ),
  ).then(() => undefined);
}
