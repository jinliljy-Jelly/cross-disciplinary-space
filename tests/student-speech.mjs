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
});
app.post("/api/v1/ai/reply", async ({ body }) => {
  if (!body.text) prompts.push(body);
  return { text: body.text ? "开场" : response };
});
app.post("/api/v1/ai/summary", async () => ({
  positions: [],
  consensus: "尚未达成共识",
  next: "继续",
}));
app.post("/api/v1/ai/ideas", async () => ({ ideas: [] }));
app.get("/api/tripo/projects/:id", async () => ({ status: "none" }));
await app.register(fastifyStatic, { root: resolve("dist") });
const url = await app.listen({ host: "127.0.0.1", port: 0 });
const browser = await chromium.launch({
  args: [
    "--enable-unsafe-swiftshader",
  ],
});
const page = await browser.newPage({ viewport: { width: 1303, height: 1065 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const touch = async (type) =>
  app.inject({
    method: "POST",
    url: "/touch",
    headers: { "x-forwarded-for": "192.168.137.110" },
    payload: { type, x: 218, y: 195, mode: type === "draft.send" ? 2 : 0 },
  });
try {
  await page.goto(url);
  await expect(page.locator(".slot-1 .identity")).toBeVisible({ timeout: 30000 });
  const chen = page.locator(".speech-1");
  const pluto = page.locator(".speech-2");
  async function topic(title) {
    await button("切换讨论问题").click();
    await button("＋ 新增问题").click();
    await page.getByLabel("新的讨论问题").fill(title);
    await button("新增并切换").click();
    await expect(page.locator(".topic-trigger")).toContainText(title);
  }
  async function startDraft() {
    if (!(await chen.isVisible())) await page.locator(".slot-1 .identity").press("ArrowUp");
    await chen.getByRole("button", { name: "Agent 起草" }).click();
    await expect(chen.locator(".student-draft")).toHaveText(response);
  }
  async function recorded(text) {
    await button("发言记录 ☰").click();
    await expect(
      page.locator(".records article").filter({ hasText: text }),
    ).toHaveCount(1, { timeout: 12000 });
    await button("收起 ×").click();
  }
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 30000 });
  await topic("独立发言");
  await startDraft();
  await button("确认发送").click();
  await recorded("第一条草稿");
  assert.equal(screen.length, 0);
  await topic("网页输入");
  await page.locator(".slot-2 .identity").press("ArrowUp");
  await expect(pluto.getByRole("textbox")).toBeVisible();
  await expect(pluto.getByRole("button", { name: "录音" })).toBeVisible();

  registry.register({
    id: "stu-a",
    memberId: "chen",
    baseUrl: "http://fake-device",
  });
  await topic("机器人确认");
  response = "网页起草机器人确认";
  await startDraft();
  await expect
    .poll(() => screen.at(-1)?.searchParams.get("text"))
    .toBe(response);
  assert.equal((await touch("draft.send")).statusCode, 200);
  assert.equal((await touch("draft.send")).statusCode, 409);
  await recorded(response);
  await topic("网页确认");
  response = "机器人起草网页确认";
  await touch("agent.request");
  await expect(chen.locator(".student-draft")).toHaveText(response);
  await page.reload();
  await expect(chen.locator(".student-draft")).toHaveText(response, {
    timeout: 15000,
  });
  await button("确认发送").click();
  await expect.poll(() => screen.at(-1)?.searchParams.get("mode")).toBe("idle");
  await recorded(response);
  assert.equal(prompts.length, 3);
  assert.ok(
    prompts.every((p) => p.member.id === "chen" && Array.isArray(p.library)),
  );
  await topic("取消草稿");
  response = "切换后应取消";
  await startDraft();
  await expect
    .poll(() => screen.at(-1)?.searchParams.get("text"))
    .toBe(response);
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
  await expect(chen).toContainText("机器人录音中");
  await touch("record.full");
  await button("发言记录 ☰").click();
  await expect(page.locator(".records")).toContainText("机器人录满自动发送");
  assert.equal(registry.recordingOwner(), null);
  await button("收起 ×").click();
  await app.inject({
    method: "POST",
    url: "/api/v1/devices/callback",
    payload: {
      event: "record.start",
      deviceId: "stu-a",
      eventId: "next-recording",
    },
  });
  await chen.getByRole("button", { name: "取消" }).click();
  await expect
    .poll(() => screen.some((u) => u.searchParams.has("cancel")))
    .toBe(true);
  await expect.poll(() => registry.recordingOwner()).toBe(null);
  assert.deepEqual(errors, []);
  console.log(
    "PASS student speech, browser audio, device handoff, reload, cancellation",
  );
} finally {
  await browser.close();
  await app.close();
}
