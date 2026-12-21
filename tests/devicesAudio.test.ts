/**
 * 音频校验与路由集成测试
 *
 * 重点是几个"错了会很难查"的点：
 *   1. WAV 头解析不能假设 fmt 一定在固定位置
 *   2. 录音上传必须突破全局 200KB 限制，否则 413
 *   3. 草稿只推给指定设备，不广播（隐私边界）
 *   4. 设备离线时下发要返回明确原因，而不是假装成功
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { DeviceRegistry } from "../server/devices/registry";
import { registerDevices, paginate } from "../server/devices/routes";
import { inspectWav, isTooShort, isTooLong, toPcm, wrapPcm } from "../server/devices/audio";
import { commandToRequest } from "../server/devices/client";
import { nullEngine, type AsrEngine } from "../server/devices/asr";
import { RECORD, RECORD_MAX_BYTES } from "../src/devices/protocol";

/** 造一段指定时长的静音 PCM */
function silence(ms: number): Buffer {
  const samples = Math.round((ms / 1000) * RECORD.sampleRate);
  return Buffer.alloc(samples * 2); // 16bit 单声道
}

/** 一个永远返回固定文字的假 ASR，避免测试依赖真模型 */
function fakeAsr(text = "建议用舵机带动耳朵"): AsrEngine {
  return {
    name: "fake",
    available: () => true,
    async transcribe() {
      return { ok: true, transcript: { text, elapsedMs: 12, language: "zh" } };
    },
  };
}

/** 记录所有下发请求的假 fetch */
function recordingFetch() {
  const calls: string[] = [];
  const impl = (async (url: string) => {
    calls.push(String(url));
    return new Response("ok", { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, impl };
}

// ───────────────────────── WAV 解析 ─────────────────────────

test("合法 WAV 能算出正确时长", () => {
  const wav = wrapPcm(silence(2000)); // 2 秒
  const r = inspectWav(wav);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.info.sampleRate, 16000);
  assert.equal(r.info.channels, 1);
  assert.equal(r.info.bitsPerSample, 16);
  assert.equal(r.info.durationMs, 2000);
});

test("非法签名被拒绝", () => {
  const bad = Buffer.concat([Buffer.from("XXXX"), Buffer.alloc(60)]);
  assert.deepEqual(inspectWav(bad), { ok: false, error: "bad_signature" });
});

test("过短的 buffer 被拒绝", () => {
  assert.deepEqual(inspectWav(Buffer.alloc(10)), { ok: false, error: "too_short" });
});

test("采样率不符时拒绝，避免静默收下错误规格的音频", () => {
  const wav = wrapPcm(silence(500), { sampleRate: 44100 });
  assert.deepEqual(inspectWav(wav), { ok: false, error: "bad_format" });
});

test("fmt 不在固定偏移时仍能解析（有额外 chunk 的情况）", () => {
  // 在 RIFF 与 fmt 之间插入一个 LIST chunk
  const pcm = silence(1000);
  const base = wrapPcm(pcm);
  const riff = base.subarray(0, 4);
  const wave = base.subarray(8, 12);
  const listChunk = Buffer.concat([Buffer.from("LIST"), Buffer.from([4, 0, 0, 0]), Buffer.from("INFO")]);
  const rest = base.subarray(12);
  const body = Buffer.concat([riff, Buffer.from([0, 0, 0, 0]), wave, listChunk, rest]);
  // 修正 RIFF 大小字段
  body.writeUInt32LE(body.length - 8, 4);

  const r = inspectWav(body);
  assert.equal(r.ok, true, "应能跳过 LIST 找到 fmt");
  if (r.ok) assert.equal(r.info.durationMs, 1000);
});

test("空音频被判为 empty", () => {
  const wav = wrapPcm(Buffer.alloc(0));
  assert.deepEqual(inspectWav(wav), { ok: false, error: "empty" });
});

test("太短与太长的判定", () => {
  const short = inspectWav(wrapPcm(silence(100)));
  assert.equal(short.ok, true);
  if (short.ok) assert.equal(isTooShort(short.info), true, "100ms 应算误触");

  const ok = inspectWav(wrapPcm(silence(2000)));
  if (ok.ok) {
    assert.equal(isTooShort(ok.info), false);
    assert.equal(isTooLong(ok.info), false);
  }
});

test("toPcm 能剥掉 WAV 头", () => {
  const pcm = silence(1000);
  assert.equal(toPcm(wrapPcm(pcm)).length, pcm.length);
});

// ───────────────────────── 命令映射 ─────────────────────────

test("命令被翻译成固件认识的 GET 请求", () => {
  assert.deepEqual(commandToRequest("http://192.168.1.11", { type: "ui", mode: "draft" }), {
    url: "http://192.168.1.11/ui?mode=draft",
    method: "GET",
  });
  assert.equal(
    commandToRequest("http://x", { type: "emotion", emotion: "happy" }).url,
    "http://x/face?expr=happy",
  );
  // 末斜杠不该产生双斜杠
  assert.equal(commandToRequest("http://x/", { type: "ui", mode: "idle" }).url, "http://x/ui?mode=idle");
  // 中文必须被 URL 编码
  const speech = commandToRequest("http://x", { type: "speech", text: "你好", page: 0 });
  assert.ok(speech.url.includes(encodeURIComponent("你好")));
});

// ───────────────────────── 路由 ─────────────────────────

async function buildApp(opts: Parameters<typeof registerDevices>[1] = {}) {
  const app = Fastify({ logger: false, bodyLimit: 200_000 });
  const registry = new DeviceRegistry();
  const devices = await registerDevices(app, { registry, ...opts });
  await app.ready();
  return { app, registry, devices };
}

test("设备注册后出现在列表里", async () => {
  const { app } = await buildApp();
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/register",
    payload: { baseUrl: "http://192.168.1.11", memberId: "chen" },
  });
  assert.equal(r.statusCode, 200);

  const list = await app.inject({ method: "GET", url: "/api/v1/devices" });
  const body = list.json();
  assert.equal(body.devices.length, 1);
  assert.equal(body.devices[0].memberId, "chen");
  await app.close();
});

test("非法 baseUrl 被拒绝", async () => {
  const { app } = await buildApp();
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/register",
    payload: { baseUrl: "not-a-url", memberId: "chen" },
  });
  assert.equal(r.statusCode, 400);
  await app.close();
});

test("回调事件能改变设备状态", async () => {
  const { app, registry } = await buildApp();
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/callback",
    payload: { event: "record.start", deviceId: "stu-a", eventId: "e1" },
  });
  assert.equal(r.statusCode, 200);
  assert.equal(registry.get("stu-a")!.uiMode, "recording");
  assert.equal(registry.recordingOwner(), "stu-a");
  await app.close();
});

test("对方录音时，后到的一方拿到 409 而不是静默失败", async () => {
  const { app, registry } = await buildApp();
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });
  await registry.register({ id: "stu-b", baseUrl: "http://b", memberId: "lin" });

  await app.inject({
    method: "POST",
    url: "/api/v1/devices/callback",
    payload: { event: "record.start", deviceId: "stu-a", eventId: "a1" },
  });
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/callback",
    payload: { event: "record.start", deviceId: "stu-b", eventId: "b1" },
  });
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().lockedBy, "stu-a");
  await app.close();
});

test("未注册设备的回调返回 404", async () => {
  const { app } = await buildApp();
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/callback",
    payload: { event: "record.start", deviceId: "ghost" },
  });
  assert.equal(r.statusCode, 404);
  await app.close();
});

test("15 秒录音能通过路由的 bodyLimit（关键：不能被 413）", async () => {
  const { app, registry } = await buildApp({ asr: fakeAsr() });
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });

  const wav = wrapPcm(silence(14000)); // ~448KB，远超全局 200KB
  assert.ok(wav.length > 200_000, "测试样本必须超过全局限制才有意义");

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/audio",
    headers: { "content-type": "audio/wav" },
    payload: wav,
  });
  assert.notEqual(r.statusCode, 413, "不应被全局 bodyLimit 拦截");
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().text, "建议用舵机带动耳朵");
  await app.close();
});

test("录音识别结果通过回调交给上层回填 draft", async () => {
  const seen: { text: string; memberId: string }[] = [];
  const { app, registry } = await buildApp({
    asr: fakeAsr("我建议先验证噪声"),
    onTranscript: (i) => seen.push({ text: i.text, memberId: i.memberId }),
  });
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });

  await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/audio",
    headers: { "content-type": "audio/wav" },
    payload: wrapPcm(silence(2000)),
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].text, "我建议先验证噪声");
  assert.equal(seen[0].memberId, "chen");
  await app.close();
});

test("太短的录音被拒绝且不调用 ASR", async () => {
  let called = false;
  const asr: AsrEngine = {
    name: "spy",
    available: () => true,
    async transcribe() {
      called = true;
      return { ok: true, transcript: { text: "x", elapsedMs: 1 } };
    },
  };
  const { app, registry } = await buildApp({ asr });
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/audio",
    headers: { "content-type": "audio/wav" },
    payload: wrapPcm(silence(100)),
  });
  assert.equal(r.statusCode, 400);
  assert.equal(called, false, "太短不应浪费一次识别");
  await app.close();
});

test("ASR 未配置时返回 503 并给出可理解的原因", async () => {
  const { app, registry } = await buildApp({ asr: nullEngine("未配置语音识别引擎") });
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/audio",
    headers: { "content-type": "audio/wav" },
    payload: wrapPcm(silence(2000)),
  });
  assert.equal(r.statusCode, 503);
  assert.ok(r.json().error.includes("语音识别"));
  await app.close();
});

test("草稿只推给指定设备，不碰另一台", async () => {
  const { calls, impl } = recordingFetch();
  const { app, registry } = await buildApp({ fetchImpl: impl });
  await registry.register({ id: "stu-a", baseUrl: "http://192.168.1.11", memberId: "chen" });
  await registry.register({ id: "stu-b", baseUrl: "http://192.168.1.12", memberId: "lin" });

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/draft",
    payload: { text: "建议用舵机带动耳朵。" },
  });
  assert.equal(r.statusCode, 200);

  // 所有请求都应指向 A，绝不能出现 B 的地址
  for (const url of calls) {
    assert.ok(url.includes("192.168.1.11"), `不该下发给 B: ${url}`);
    assert.ok(!url.includes("192.168.1.12"), `泄漏到 B: ${url}`);
  }
  // 应该先切 UI 再发文字
  assert.ok(calls[0].includes("/ui?mode=draft"));
  assert.ok(calls[1].includes("/draft?text="), "草稿应走 /draft?text=（固件没有 /speech）");
  await app.close();
});

test("长草稿按主机分页，只下发第一页内容", async () => {
  const { calls, impl } = recordingFetch();
  const { app, registry } = await buildApp({ fetchImpl: impl });
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });

  const longText = "讨论".repeat(200);
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/draft",
    payload: { text: longText },
  });
  const body = r.json();
  assert.ok(body.total > 1, "长文本应分页");
  assert.equal(body.pages.length, body.total);
  // 只下发一次草稿，且内容等于第 0 页（固件自己折行，不需要 page 参数）
  const draftCalls = calls.filter((c) => c.includes("/draft?text="));
  assert.equal(draftCalls.length, 1);
  assert.ok(draftCalls[0].includes(encodeURIComponent(body.pages[0])));
  await app.close();
});

test("离线设备不下发命令，返回 409 而非假装成功", async () => {
  const { calls, impl } = recordingFetch();
  const { app, registry } = await buildApp({ fetchImpl: impl });
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });
  // 制造离线
  const raw = (registry as unknown as { devices: Map<string, { lastSeenAt: number }> }).devices;
  raw.get("stu-a")!.lastSeenAt = Date.now() - 60_000;
  registry.sweep();

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/stu-a/command",
    payload: { type: "emotion", emotion: "happy" },
  });
  assert.equal(r.statusCode, 409);
  assert.equal(calls.length, 0, "离线时不该发出请求");
  await app.close();
});

test("非 WebSocket 请求访问 stream 时降级为快照", async () => {
  const { app, registry } = await buildApp();
  await registry.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });
  const r = await app.inject({ method: "GET", url: "/api/v1/devices/stream" });
  const body = r.json();
  assert.equal(body.fallback, true);
  assert.equal(body.devices.length, 1);
  await app.close();
});

test("分页对外暴露的常量与实现一致", () => {
  const pages = paginate("字".repeat(200));
  assert.equal(pages.join("").length, 200);
});
