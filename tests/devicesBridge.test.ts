/**
 * 固件回调桥测试 —— 7070 → 主服务的转发
 *
 * 这条桥存在的唯一理由：固件写死了 `POST http://192.168.137.1:7070/touch`。
 * 所以测试重点是"固件按它自己的格式发过来，主服务能正常处理"，
 * 而不是桥的内部实现。
 */

import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { startFirmwareCallbackBridge, closeFirmwareCallbackBridge } from "../server/devices/bridge";
import { registerDevices } from "../server/devices/routes";
import { DeviceRegistry } from "../server/devices/registry";
import { RecordPipeline } from "../server/devices/pipeline";
import { nullEngine } from "../server/devices/asr";

/** 找一个空闲端口，避免测试之间抢 7070 */
async function freePort(): Promise<number> {
  const net = await import("node:net");
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });
}

test("桥把固件格式的 /touch 转发给主服务", async () => {
  const app = Fastify();
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });

  const received: unknown[] = [];
  await registerDevices(app, {
    registry,
    asr: nullEngine(),
    onEvent: (e) => received.push(e),
  });

  const mainPort = await freePort();
  await app.listen({ port: mainPort, host: "127.0.0.1" });

  const bridgePort = await freePort();
  const bridge = await startFirmwareCallbackBridge({
    listenPort: bridgePort,
    targetPort: mainPort,
  });
  assert.equal(bridge.length, 1, "桥应启动成功");

  // 完全按固件 notifyEvent 的格式发：POST /touch，body 无 deviceId
  const r = await fetch(`http://127.0.0.1:${bridgePort}/touch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: "touch", type: "record.start", x: 80, y: 195, mode: 0 }),
  });

  assert.equal(r.status, 200);
  const body = (await r.json()) as { ok: boolean };
  assert.equal(body.ok, true);
  assert.equal(received.length, 1, "主服务应收到转发的事件");

  await closeFirmwareCallbackBridge(bridge!);
  await app.close();
});

test("桥拒绝白名单之外的路径，不当开放代理", async () => {
  const app = Fastify();
  await app.listen({ port: 0, host: "127.0.0.1" });
  const mainPort = (app.server.address() as { port: number }).port;

  const bridgePort = await freePort();
  const bridge = await startFirmwareCallbackBridge({
    listenPort: bridgePort,
    targetPort: mainPort,
  });
  assert.ok(bridge.length > 0);

  const r = await fetch(`http://127.0.0.1:${bridgePort}/api/v1/ai/chat`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(r.status, 404, "非设备路径应被拒绝");

  await closeFirmwareCallbackBridge(bridge!);
  await app.close();
});

test("桥在主服务未启动时不崩溃，返回 502", async () => {
  const deadPort = await freePort();
  const bridgePort = await freePort();
  const bridge = await startFirmwareCallbackBridge({
    listenPort: bridgePort,
    targetPort: deadPort,
  });
  assert.ok(bridge.length > 0);

  const r = await fetch(`http://127.0.0.1:${bridgePort}/touch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: "touch", type: "record.end" }),
  });
  assert.equal(r.status, 502);

  await closeFirmwareCallbackBridge(bridge!);
});

test("桥在端口被占用时返回 null 而不是抛异常", async () => {
  const port = await freePort();
  // 先占住
  const blocker = await startFirmwareCallbackBridge({ listenPorts: [port], targetPort: 1 });
  assert.ok(blocker);

  // 再抢同一个端口
  const second = await startFirmwareCallbackBridge({ listenPorts: [port], targetPort: 1 });
  assert.equal(second.length, 0, "端口被占用应返回空数组，让主服务照常启动");

  await closeFirmwareCallbackBridge(blocker!);
});

test("两个端口都接：7070 头顶传感器 + 7072 屏幕按钮", async () => {
  // 踩过的坑：固件里屏幕点击走 VOICE_PORT(7072)，头顶传感器才走 TOUCH_PORT(7070)。
  // 只监听 7070 的话，屏幕上的「录音」「说完了」全部发不出去。
  const app = Fastify();
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });

  const received: Array<{ event: string }> = [];
  await registerDevices(app, {
    registry,
    asr: nullEngine(),
    onEvent: (e) => received.push(e as unknown as { event: string }),
  });
  const mainPort = await freePort();
  await app.listen({ port: mainPort, host: "127.0.0.1" });

  const p7070 = await freePort();
  const p7072 = await freePort();
  const bridges = await startFirmwareCallbackBridge({
    listenPorts: [p7070, p7072],
    targetPort: mainPort,
  });
  assert.equal(bridges.length, 2, "两个端口都应起来");

  // 屏幕按钮 → 7072
  const r1 = await fetch(`http://127.0.0.1:${p7072}/touch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: "touch", type: "record.end", x: 183, y: 209, mode: 1 }),
  });
  assert.equal(r1.status, 200);

  // 头顶传感器 → 7070
  const r2 = await fetch(`http://127.0.0.1:${p7070}/touch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: "touch", type: "pet" }),
  });
  assert.equal(r2.status, 200);

  assert.ok(
    received.some((e) => e.event === "record.end"),
    "7072 的屏幕按钮事件必须被转发",
  );

  await closeFirmwareCallbackBridge(bridges);
  await app.close();
});

test("完整链路：固件 /touch → 桥 → 主服务 → 取 WAV → 推草稿", async () => {
  const app = Fastify();
  const registry = new DeviceRegistry();

  // 一台假设备，记录主机发来的请求
  const calls: string[] = [];
  const fakeDevice = Fastify();
  fakeDevice.get("/record", async (req) => {
    calls.push(`GET ${req.url}`);
    // 2 秒 16k 单声道 WAV
    const sr = 16000;
    const data = Buffer.alloc(sr * 2 * 2);
    const hdr = Buffer.alloc(44);
    hdr.write("RIFF", 0);
    hdr.writeUInt32LE(36 + data.length, 4);
    hdr.write("WAVE", 8);
    hdr.write("fmt ", 12);
    hdr.writeUInt32LE(16, 16);
    hdr.writeUInt16LE(1, 20);
    hdr.writeUInt16LE(1, 22);
    hdr.writeUInt32LE(sr, 24);
    hdr.writeUInt32LE(sr * 2, 28);
    hdr.writeUInt16LE(2, 32);
    hdr.writeUInt16LE(16, 34);
    hdr.write("data", 36);
    hdr.writeUInt32LE(data.length, 40);
    return Buffer.concat([hdr, data]);
  });
  fakeDevice.get("/*", async (req) => {
    calls.push(`GET ${req.url}`);
    return { ok: true };
  });
  await fakeDevice.listen({ port: 0, host: "127.0.0.1" });
  const devicePort = (fakeDevice.server.address() as { port: number }).port;

  registry.register({
    id: "stu-a",
    baseUrl: `http://127.0.0.1:${devicePort}`,
    memberId: "chen",
  });

  const asr = {
    name: "fake",
    available: () => true,
    async transcribe() {
      return { ok: true as const, transcript: { text: "完整链路测试", language: "zh", elapsedMs: 1 } };
    },
  };
  const pipeline = new RecordPipeline({ registry, asr });

  await registerDevices(app, { registry, asr, pipeline });
  const mainPort = await freePort();
  await app.listen({ port: mainPort, host: "127.0.0.1" });

  const bridgePort = await freePort();
  const bridge = await startFirmwareCallbackBridge({ listenPort: bridgePort, targetPort: mainPort });
  assert.ok(bridge.length > 0);

  // 固件点「说完了」
  const r = await fetch(`http://127.0.0.1:${bridgePort}/touch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: "touch", type: "record.end", x: 183, y: 209, mode: 1 }),
  });
  assert.equal(r.status, 200);

  // 闭环是异步的，等它跑完
  await new Promise((res) => setTimeout(res, 200));

  assert.ok(calls.some((c) => c.includes("/record?stop=1")), `应取 WAV，实际: ${calls.join(" | ")}`);
  // 录音这条路**不推草稿**：学生亲口说了什么就是什么，
  // 再让他确认一遍等于怀疑他自己的表达。取完 WAV、转完文字就该回待机。
  assert.ok(
    !calls.some((c) => c.includes("/draft?text=")),
    `录音路不应推草稿，实际: ${calls.join(" | ")}`,
  );
  assert.ok(
    calls.some((c) => c.includes("/ui?mode=idle")),
    `录音后应回待机，实际: ${calls.join(" | ")}`,
  );

  await closeFirmwareCallbackBridge(bridge!);
  await fakeDevice.close();
  await app.close();
});

/**
 * 草稿确认这条路：网页推草稿 → 学生点「发送」→ 文字回到网页。
 *
 * 回归测试，对应一个实际踩到的坑：草稿正文必须由**服务端**记着。
 * 早先记在网页内存里，学生一刷新页面记录就没了，再点「发送」时
 * 网页不知道要发什么、静默跳过——现象是"点了发送电脑没反应"。
 */
test("设备点发送时，事件里带上草稿正文", async () => {
  const app = Fastify();
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });

  const events: { event: string; memberId: string; payload?: Record<string, unknown> }[] = [];
  await registerDevices(app, {
    registry,
    asr: nullEngine(),
    onEvent: (e) => events.push(e as (typeof events)[number]),
    fetchImpl: (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch,
  });

  // 先推一份草稿（网页点完 Agent 后做的事）
  const draft = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/draft",
    payload: { text: "我想从共享交通的供需波动说起。" },
  });
  assert.equal(draft.statusCode, 200);

  // 学生点机器人上的「发送」。固件只发事件名，不带正文。
  const tap = await app.inject({
    method: "POST",
    url: "/touch",
    headers: { "x-forwarded-for": "192.168.137.110" },
    payload: { type: "draft.send", x: 240, y: 207, mode: 2 },
  });
  assert.equal(tap.statusCode, 200);

  const sent = events.filter((e) => e.event === "draft.send");
  assert.equal(sent.length, 1, "应只上报一次 draft.send（重复广播会让网页落两条发言）");
  // 正文必须跟着回去：网页靠它落成发言，缺了就等于没发
  assert.equal(sent[0].payload?.text, "我想从共享交通的供需波动说起。");
  assert.equal(sent[0].memberId, "chen");

  await app.close();
});

test("没有推过草稿就点发送：明确报错，不瞎猜内容", async () => {
  const app = Fastify();
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });

  await registerDevices(app, { registry, asr: nullEngine() });

  // 服务刚重启、或设备上还留着旧草稿时会发生
  const tap = await app.inject({
    method: "POST",
    url: "/touch",
    headers: { "x-forwarded-for": "192.168.137.110" },
    payload: { type: "draft.send", x: 240, y: 207, mode: 2 },
  });
  // 不能静默吞掉：学生点了发送却什么都没发生是最难排查的状态
  assert.equal(tap.statusCode, 409);
  assert.match(tap.json<{ error: string }>().error, /没有待确认的草稿/);

  await app.close();
});
