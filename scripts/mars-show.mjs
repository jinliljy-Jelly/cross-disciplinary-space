import Fastify from "fastify";
import serve from "@fastify/static";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { request } from "node:http";
const app = Fastify();
const port = Number(process.env.MARS_PORT || 5194);
const target = { hostname: "127.0.0.1", port: 3001 };
await app.register(serve, {
  root: fileURLToPath(new URL("../dist/", import.meta.url)),
  maxAge: 0,
});
app.get("/show-health", async () => ({ show: "mars", pid: process.pid }));
app.addContentTypeParser(
  "audio/wav",
  { parseAs: "buffer", bodyLimit: 8388608 },
  (_, body, done) => done(null, body),
);
function proxy(req, reply) {
  reply.hijack();
  const res = reply.raw;
  const body = req.body;
  const headers = body
    ? { "content-type": "audio/wav", "content-length": body.length }
    : {};
  const upstream = request(
    { ...target, method: req.method, path: req.url, headers },
    (r) => {
      res.writeHead(r.statusCode, {
        "content-type": r.headers["content-type"] || "application/json",
      });
      r.on("error", () => res.destroy());
      r.pipe(res);
    },
  );
  upstream.setTimeout(35000, () => upstream.destroy());
  upstream.on("error", () => {
    if (!res.headersSent)
      res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "请检查本地 3001 语音服务" }));
  });
  res.on("close", () => upstream.destroy());
  upstream.end(body);
}
app.get("/api/v1/health", proxy);
app.post("/api/v1/voice/transcribe", proxy);
app.server.on("upgrade", (req, client, head) => {
  if (
    req.url !== "/api/v1/devices/ws" ||
    req.headers.upgrade?.toLowerCase() !== "websocket"
  )
    return client.destroy();
  const upstream = request({ ...target, path: req.url, headers: req.headers });
  client.on("error", () => client.destroy());
  client.on("close", () => upstream.destroy());
  upstream.on("error", () => client.destroy());
  upstream.on("response", (res) => {
    res.resume();
    client.destroy();
  });
  upstream.on("upgrade", (res, remote, first) => {
    remote.on("error", () => client.destroy());
    remote.on("close", () => client.destroy());
    client.on("close", () => remote.destroy());
    if (client.destroyed) return remote.destroy();
    client.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        Object.entries(res.headers)
          .map(([k, v]) => k + ": " + v)
          .join("\r\n") +
        "\r\n\r\n",
    );
    if (first.length) client.write(first);
    if (head.length) remote.write(head);
    remote.pipe(client);
    client.pipe(remote);
  });
  upstream.end();
});
try {
  await app.listen({ host: "127.0.0.1", port });
  console.log("Ready: http://127.0.0.1:" + port + "/");
  // 仅成功占用演示端口的进程负责语音服务，.env 留在独立子进程中。
  const voice = fork(new URL("../server/show.ts", import.meta.url), ["--auto"], {
    cwd: new URL("../", import.meta.url),
    execArgv: ["--env-file-if-exists=.env", "--import", "tsx"],
    windowsHide: true,
  });
  voice.once("error", () => console.error("语音服务未启动，仍可使用模拟播放。"));
  app.server.once("close", () => {
    if (voice.connected) voice.disconnect();
  });
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
