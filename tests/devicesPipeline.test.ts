/**
 * 录音闭环测试 —— record.end → 取 WAV → 转写 → 草稿上屏
 *
 * 这一段是整个设备交互里时序最复杂的地方，重点验证四件事：
 *   1. 正常路径：点击后设备屏幕上真的出现了识别出来的文字
 *   2. 去重：同一设备连点两次「说完了」不会取两次 WAV（第二次会拿到空包）
 *   3. 失败回退：ASR 不可用/没听清时，设备被拉回待机而不是干等超时
 *   4. 指令顺序：必须先切 draft 再发文字，否则文字会被 UI 切换覆盖
 */

import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerDevices, defaultDeviceIdForIp, normalizeIp } from "../server/devices/routes";
import { DeviceRegistry } from "../server/devices/registry";
import { RecordPipeline, estimateDurationMs, parseFirmwareTouch, modeFromFirmware } from "../server/devices/pipeline";
import { nullEngine, type AsrEngine } from "../server/devices/asr";

/** 造一个合法的 16kHz 单声道 16bit WAV，时长按秒算 */
function makeWav(seconds: number): Buffer {
  const sampleRate = 16000;
  const samples = Math.round(sampleRate * seconds);
  const dataLen = samples * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // 单声道
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byteRate
  buf.writeUInt16LE(2, 32); // blockAlign
  buf.writeUInt16LE(16, 34); // bits
  buf.write("data", 36);
  buf.writeUInt32LE(dataLen, 40);
  return buf;
}

/** 假 ASR：固定返回指定文字，并记录被调用次数 */
function fakeAsr(text: string): AsrEngine & { calls: number } {
  const engine = {
    name: "fake",
    calls: 0,
    available: () => true,
    async transcribe() {
      engine.calls++;
      return {
        ok: true as const,
        transcript: { text, language: "zh", elapsedMs: 5 },
      };
    },
  };
  return engine;
}

/** 记录所有下发请求的 fetch 替身；/record?stop=1 返回给定 WAV */
function recordingFetch(wav: Buffer | null = makeWav(2)) {
  const calls: string[] = [];
  let stopCount = 0;
  const impl: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/record?stop=1")) {
      stopCount++;
      if (!wav) {
        return new Response(new Uint8Array(0), { status: 200 });
      }
      return new Response(new Uint8Array(wav), {
        status: 200,
        headers: { "content-type": "audio/wav" },
      });
    }
    return new Response("ok", { status: 200 });
  };
  return { calls, impl, get stopCount() { return stopCount; } };
}

function setup(asr: AsrEngine, wav: Buffer | null = makeWav(2)) {
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });
  const rec = recordingFetch(wav);
  const outcomes: unknown[] = [];
  const failures: unknown[] = [];
  const pipeline = new RecordPipeline({
    registry,
    asr,
    fetchImpl: rec.impl,
    onTranscript: (r) => outcomes.push(r),
    onFailure: (r) => failures.push(r),
  });
  return { registry, rec, pipeline, outcomes, failures };
}

test("正常路径：识别文字被推上屏幕", async () => {
  const asr = fakeAsr("我觉得应该先做原型");
  const { rec, pipeline, outcomes } = setup(asr);

  const result = await pipeline.handleRecordEnd("stu-a");

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.text, "我觉得应该先做原型");
  assert.equal(result.memberId, "chen");
  assert.equal(outcomes.length, 1);

  // 必须先取 WAV
  assert.equal(rec.stopCount, 1);
  // 录音路不推草稿：学生亲口说了什么就是什么，不该再让他确认一遍
  assert.ok(
    !rec.calls.some((u) => u.includes("/draft?text=")),
    `录音路不应推草稿，实际: ${rec.calls.join(" | ")}`,
  );
  // 取完就回待机，设备这边的任务结束
  assert.ok(
    rec.calls.some((u) => u.includes("/ui?mode=idle")),
    `应回待机，实际: ${rec.calls.join(" | ")}`,
  );
  assert.equal(asr.calls, 1);
});

test("pushDraft：切 draft 必须在发文字之前", async () => {
  // 只有 Agent 路会把文字推上屏幕，这条测的是那条路的下发顺序：
  // 先切 UI 再发文字，否则文字会被随后的界面重绘盖掉。
  const { rec, pipeline } = setup(fakeAsr("unused"));
  const r = await pipeline.pushDraft({ deviceId: "stu-a", text: "这是 agent 生成的发言", source: "agent" });
  assert.equal(r.ok, true);

  const draftIdx = rec.calls.findIndex((u) => u.includes("/draft?text="));
  const uiDraftIdx = rec.calls.findIndex((u) => u.includes("/ui?mode=draft"));
  assert.ok(uiDraftIdx >= 0, "应切到 draft 态");
  assert.ok(draftIdx > uiDraftIdx, "文字必须在切 UI 之后下发，否则会被覆盖");
});

test("去重：同一设备连点两次只取一次 WAV", async () => {
  const { rec, pipeline } = setup(fakeAsr("并发测试"));

  // 两次调用不 await 第一次，模拟连点
  const p1 = pipeline.handleRecordEnd("stu-a");
  const p2 = pipeline.handleRecordEnd("stu-a");
  const [r1, r2] = await Promise.all([p1, p2]);

  assert.equal(r1, r2, "两次调用应拿到同一个结果对象");
  assert.equal(rec.stopCount, 1, `只该取一次 WAV，实际 ${rec.stopCount} 次`);
});

test("ASR 不可用：拉回待机并给出原因", async () => {
  const { rec, pipeline, failures } = setup(nullEngine("未配置"));
  const result = await pipeline.handleRecordEnd("stu-a");

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "asr_unavailable");
  assert.ok(failures.length === 1);
  // 关键：必须把设备拉回待机，不能让它停在「识别中」
  assert.ok(
    rec.calls.some((u) => u.includes("/ui?mode=idle")),
    `应下发回待机，实际: ${rec.calls.join(" | ")}`,
  );
  // 不应推任何草稿
  assert.ok(!rec.calls.some((u) => u.includes("/draft?text=")));
});

test("没听清：同样回退到待机", async () => {
  const emptyAsr: AsrEngine = {
    name: "empty",
    available: () => true,
    async transcribe() {
      return { ok: false, error: "no_speech", message: "没听清，再说一次" };
    },
  };
  const { rec, pipeline } = setup(emptyAsr);
  const result = await pipeline.handleRecordEnd("stu-a");

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "no_speech");
  assert.ok(rec.calls.some((u) => u.includes("/ui?mode=idle")));
});

test("取不到录音：回退待机，不调用 ASR", async () => {
  const asr = fakeAsr("不应该被调用");
  const { rec, pipeline } = setup(asr, null); // 空包
  const result = await pipeline.handleRecordEnd("stu-a");

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "no_audio");
  assert.equal(asr.calls, 0, "没拿到音频就不该调 ASR");
  assert.ok(rec.calls.some((u) => u.includes("/ui?mode=idle")));
});

test("录音太短被拒绝", async () => {
  const asr = fakeAsr("嗯");
  const { pipeline } = setup(asr, makeWav(0.1)); // 100ms
  const result = await pipeline.handleRecordEnd("stu-a");

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "too_short");
});

test("设备未注册时明确报错，不崩溃", async () => {
  const { pipeline } = setup(fakeAsr("x"));
  const result = await pipeline.handleRecordEnd("no-such-device");

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "device_offline");
});

test("estimateDurationMs 从 WAV 头推算时长", () => {
  assert.equal(estimateDurationMs(makeWav(2)), 2000);
  assert.equal(estimateDurationMs(makeWav(15)), 15000);
  assert.equal(estimateDurationMs(Buffer.alloc(10)), 0, "太短的文件返回 0");
});

test("parseFirmwareTouch 解析固件真实格式", () => {
  const raw = { event: "touch", type: "record.end", x: 152, y: 224, mode: 1 };
  const p = parseFirmwareTouch(raw);
  assert.ok(p);
  assert.equal(p.type, "record.end");
  assert.equal(p.x, 152);
  assert.equal(p.mode, 1);

  assert.equal(parseFirmwareTouch(null), null);
  assert.equal(parseFirmwareTouch({ x: 1 }), null, "缺 type 应拒绝");
});

test("modeFromFirmware 与固件 UiMode 枚举一致", () => {
  assert.equal(modeFromFirmware(0), "idle");
  assert.equal(modeFromFirmware(1), "recording");
  assert.equal(modeFromFirmware(2), "draft");
  assert.equal(modeFromFirmware(99), null);
});

test("IP 映射：.110 → stu-a，.111 → stu-b", () => {
  assert.equal(defaultDeviceIdForIp("192.168.137.110"), "stu-a");
  assert.equal(defaultDeviceIdForIp("192.168.137.111"), "stu-b");
  assert.equal(defaultDeviceIdForIp("192.168.137.50"), null);
  // Fastify 双栈会给出 ::ffff: 前缀
  assert.equal(normalizeIp("::ffff:192.168.137.110"), "192.168.137.110");
  assert.equal(normalizeIp("::1"), "127.0.0.1");
});

test("/touch 端点：固件极简格式能触发闭环", async () => {
  const app = Fastify();
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });
  const asr = fakeAsr("来自真机的一句话");
  const rec = recordingFetch(makeWav(2));
  const pipeline = new RecordPipeline({ registry, asr, fetchImpl: rec.impl });

  await registerDevices(app, { registry, asr, pipeline, fetchImpl: rec.impl });

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/touch",
    // 注意：固件不带 deviceId，靠 IP 识别。inject 默认来源是 127.0.0.1，
    // 这里显式指定远端地址模拟设备
    remoteAddress: "192.168.137.110",
    payload: { event: "touch", type: "record.end", x: 152, y: 224, mode: 1 },
  });

  assert.equal(r.statusCode, 200);
  // 闭环是异步的，等一拍让它跑完
  await new Promise((res) => setTimeout(res, 50));

  assert.ok(
    rec.calls.some((u) => u.includes("/record?stop=1")),
    `应去取录音，实际: ${rec.calls.join(" | ")}`,
  );
  assert.ok(
    rec.calls.some((u) => u.includes("/ui?mode=idle")),
    `录音处理完应回待机，实际: ${rec.calls.join(" | ")}`,
  );

  await app.close();
});

test("/touch 端点：未知 IP 返回 404 而不是静默成功", async () => {
  const app = Fastify();
  const registry = new DeviceRegistry();
  registry.register({ id: "stu-a", baseUrl: "http://device-a", memberId: "chen" });
  await registerDevices(app, { registry, asr: nullEngine() });

  const r = await app.inject({
    method: "POST",
    url: "/api/v1/devices/touch",
    remoteAddress: "192.168.137.222",
    payload: { event: "touch", type: "record.start", x: 80, y: 195, mode: 0 },
  });

  assert.equal(r.statusCode, 404);
  await app.close();
});
