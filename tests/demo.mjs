import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const url =
  process.env.TEST_URL || "http://127.0.0.1:4173/cross-disciplinary-space/";
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1303, height: 1065 } });
const api = [],
  errors = [],
  failedResources = [],
  models = new Set();
page.on("request", (r) => {
  if (new URL(r.url()).pathname.startsWith("/api/")) api.push(r.url());
});
page.on("websocket", (socket) => {
  if (new URL(socket.url()).pathname.startsWith("/api/")) api.push(socket.url());
});
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400) failedResources.push(r.url() + ": " + r.status());
  if (r.url().endsWith(".glb") && r.ok()) models.add(r.url());
});
try {
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(url)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 30000, message: "Production preview is ready" },
    )
    .toBe(200);
  await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
  await expect(page.getByLabel("AI 模式")).toHaveValue("offline");
  await expect(page.getByLabel("AI 模式")).toBeDisabled();
  await expect(page.getByLabel("AI 模式").locator("option")).toHaveCount(1);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 60000 });
  await expect(
    page.getByRole("button", { name: "＋ 加入讨论", exact: true }),
  ).toBeEnabled();
  // Initial scripted discussion must finish before hovering or joining.
  await expect(page.locator(".speech:not(.member-summary)")).toHaveCount(0, {
    timeout: 45000,
  });
  assert.ok(
    models.size >= 3,
    "Three initial character models loaded under the repository path",
  );
  await page.mouse.move(470, 510);
  await expect(page.locator(".member-summary")).toContainText("本地观点摘录", {
    timeout: 10000,
  });
  await expect(page.locator(".member-summary")).toContainText("舵机");
  await page.mouse.move(650, 850);
  await page.getByRole("button", { name: "＋ 加入讨论", exact: true }).click();
  await page.locator(".roster button").filter({ hasText: "个人分身" }).click();
  await page.getByLabel("指定成员").selectOption("me");
  await page.getByLabel("发言内容").fill("什么是舵机？");
  await page.getByRole("button", { name: "发送 ↗", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "发送 ↗", exact: true }),
  ).toBeVisible({ timeout: 60000 });
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  await expect(page.locator(".records")).toContainText("百叶");
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByLabel("发言内容")).toBeVisible();
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  await expect(page.locator(".records")).toContainText("百叶");
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.getByRole("button", { name: "切换讨论问题" }).click();
  await page.getByRole("button", { name: "＋ 新增问题" }).click();
  await page.getByLabel("新的讨论问题").fill("如何设计耳朵的反馈？");
  await page.getByRole("button", { name: "新增并切换" }).click();
  await expect(page.locator(".topic-trigger")).toContainText(
    "如何设计耳朵的反馈？",
  );
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  await expect(page.locator(".records article")).toHaveCount(0);
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page.getByRole("button", { name: "＋ 新建项目" }).click();
  await expect(page.getByRole("radio")).toHaveCount(3);
  await expect(
    page.getByRole("radio", { name: /结合项目内容创建场景/ }),
  ).toHaveCount(0);
  await page.locator(".modal input").fill("火星探索演示");
  await page.locator(".modal textarea").fill("火星基地如何导航？");
  await page.getByRole("radio", { name: /火星基地/ }).click();
  await page.getByRole("button", { name: "创建并进入 ↗" }).click();
  await expect(page.locator(".project-control")).toContainText("火星探索演示");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 60000 });
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator(".project-control")).toContainText("火星探索演示");
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page.getByRole("button", { name: "＋ 新建项目" }).click();
  await expect(page.getByRole("radio")).toHaveCount(3);
  await expect(
    page.getByRole("radio", { name: /火星科研穹顶/ }),
  ).toBeVisible();
  await page.locator(".modal input").fill("火星穹顶演示");
  await page.locator(".modal textarea").fill("如何在穹顶内开展科研讨论？");
  await page.getByRole("radio", { name: /火星科研穹顶/ }).click();
  await page.getByRole("button", { name: "创建并进入 ↗" }).click();
  await expect(page.locator(".project-control")).toContainText("火星穹顶演示");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 60000 });
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator(".project-control")).toContainText("火星穹顶演示");
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page
    .locator(".project-menu button")
    .filter({ hasText: "一起制作一个机器人小狗" })
    .click();
  await expect(page.locator(".topic-trigger")).toContainText(
    "如何设计耳朵的反馈？",
  );
  await page.getByRole("button", { name: "切换讨论问题" }).click();
  await page
    .locator(".topic-menu button")
    .filter({ hasText: "小狗怎样回应摸头才自然？" })
    .click();
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  await expect(page.locator(".records")).toContainText("百叶");
  const before = await page.locator(".records article").count();
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.getByRole("button", { name: "A 同学发言" }).click();
  await expect(page.getByRole("button", { name: "录音" })).toHaveCount(0);
  await page.getByRole("button", { name: "Agent 起草" }).click();
  await expect(page.locator(".student-draft")).toContainText("舵机");
  await page.getByRole("button", { name: "确认发送" }).click();
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  await expect(page.locator(".records article")).toHaveCount(before + 1);
  assert.deepEqual(api, [], "No backend requests in the static demo");
  assert.deepEqual(errors, [], "No uncaught browser errors");
  assert.deepEqual(failedResources, [], "All page and model resources loaded");
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  console.log(
    "PASS static demo: models, local member summary, join, reply, topics, projects, presets (classroom, mars, mars dome), persistence; zero API requests/errors",
  );
} finally {
  await browser.close();
}
