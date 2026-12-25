// npm run build 后运行 node --import tsx tests/student-speech.mjs。只使用本机模拟设备和模型。
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { resolve } from "node:path";
import { registerDevices } from "../server/devices/routes.ts";
import { DeviceRegistry } from "../server/devices/registry.ts";

const app = Fastify();
const registry = new DeviceRegistry();
const screen = [];
const prompts = [];
let response = "第一条草稿";
await registerDevices(app, {
  registry,
  pipeline: {
    notifyAgentRequest() {},
    handleRecordEnd: async () => ({ ok: true, text: "机器人录满自动发送" }),
  },
  fetchImpl: async (url) => {
    screen.push(new URL(url));
    return new Response("ok");
  },
  asr: {
    name: "test",
    available: () => true,
    transcribe: async () => ({
      ok: true,
      transcript: { text: "用电脑录音", elapsedMs: 10, language: "zh" },
    }),
  },
});
app.post("/api/v1/ai/reply", async ({ body }) => {
  if (!body.text) prompts.push(body);
  return { text: body.text ? "开场" : response };
});
app.post("/api/v1/ai/summary", async () => ({ positions: [], consensus: "尚未达成共识", next: "继续" }));
app.post("/api/v1/ai/ideas", async () => ({ ideas: [] }));
app.get("/api/tripo/projects/:id", async () => ({ status: "none" }));
await app.register(fastifyStatic, { root: resolve("dist") });
const url = await app.listen({ host: "127.0.0.1", port: 0 });
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
const page = await browser.newPage({ viewport: { width: 1303, height: 1065 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const touch = async (type) => app.inject({
  method: "POST", url: "/touch", headers: { "x-forwarded-for": "192.168.137.110" },
  payload: { type, x: 218, y: 195, mode: type === "draft.send" ? 2 : 0 },
});
try {
  await page.goto(url);
  await expect(button("A 同学发言")).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel("AI 模式")).toBeEnabled({ timeout: 45000 });
  await button("A 同学发言").click();
  await button("Agent 起草").click();
  await expect(page.locator(".student-draft")).toHaveText(response);
  await button("确认发送").click();
  assert.equal(screen.length, 0);
  await button("Pluto发言").click();
  await button("录音").click();
  await expect(button("说完了")).toBeVisible();
  await page.waitForTimeout(750); // 满足 WAV 最短时长
  await button("说完了").click();
  await expect(page.locator(".student-panel")).toHaveCount(0, { timeout: 10000 });
  await button("发言记录 ☰").click();
  await expect(page.locator(".records")).toContainText("用电脑录音");
  await expect(page.locator(".records")).toContainText("第一条草稿");
  await button("收起 ×").click();

  registry.register({ id: "stu-a", memberId: "chen", baseUrl: "http://fake-device" });
  response = "网页起草机器人确认";
  await button("A 同学发言").click();
  await button("Agent 起草").click();
  await expect.poll(() => screen.at(-1)?.searchParams.get("text")).toBe(response);
  assert.equal((await touch("draft.send")).statusCode, 200);
  assert.equal((await touch("draft.send")).statusCode, 409);
  await expect(page.locator(".student-panel")).toHaveCount(0);
  response = "机器人起草网页确认";
  await touch("agent.request");
  await expect(page.locator(".student-draft")).toHaveText(response);
  await page.reload();
  await expect(page.locator(".student-draft")).toHaveText(response, { timeout: 15000 });
  await button("确认发送").click();
  await expect.poll(() => screen.at(-1)?.searchParams.get("mode")).toBe("idle");
  await button("发言记录 ☰").click();
  for (const text of ["网页起草机器人确认", "机器人起草网页确认"])
    await expect(page.locator(".records article").filter({ hasText: text })).toHaveCount(1);
  await button("收起 ×").click();
  assert.equal(prompts.length, 3);
  assert.ok(prompts.every((p) => p.member.id === "chen" && Array.isArray(p.library)));

  response = "切换后应取消";
  await button("A 同学发言").click();
  await button("Agent 起草").click();
  await expect.poll(() => screen.at(-1)?.searchParams.get("text")).toBe(response);
  await button("切换讨论问题").click();
  await button("＋ 新增问题").click();
  await page.getByLabel("新的讨论问题").fill("下一个问题");
  await button("新增并切换").click();
  await expect.poll(() => screen.at(-1)?.searchParams.get("mode")).toBe("idle");
  assert.equal((await touch("draft.send")).statusCode, 409);
  await button("发言记录 ☰").click();
  await expect(page.locator(".records article")).toHaveCount(0);
  await button("收起 ×").click();
  await touch("record.start");
  await expect(page.locator(".student-panel")).toContainText("机器人录音中");
  await touch("record.full");
  await button("发言记录 ☰").click();
  await expect(page.locator(".records")).toContainText("机器人录满自动发送");
  assert.equal(registry.recordingOwner(), null);
  await button("收起 ×").click();
  await app.inject({ method: "POST", url: "/api/v1/devices/callback",
    payload: { event: "record.start", deviceId: "stu-a", eventId: "next-recording" } });
  await page.locator(".student-panel").getByRole("button", { name: "取消" }).click();
  await expect.poll(() => screen.some((u) => u.searchParams.has("cancel"))).toBe(true);
  await expect.poll(() => registry.recordingOwner()).toBe(null);
  assert.deepEqual(errors, []);
  console.log("PASS student speech, browser audio, device handoff, reload, cancellation");
} finally {
  await browser.close();
  await app.close();
}
