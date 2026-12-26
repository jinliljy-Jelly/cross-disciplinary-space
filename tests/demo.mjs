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
  if (new URL(socket.url()).pathname.startsWith("/api/"))
    api.push(socket.url());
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
  const button = (name) => page.getByRole("button", { name, exact: true });
  await expect(page.locator(".join, .composer")).toHaveCount(0);
  await expect(page.locator(".name-tag")).toHaveCount(3);
  if (process.env.DEMO_SCREENSHOT)
    await page.screenshot({ path: process.env.DEMO_SCREENSHOT });
  await expect(page.locator('.role-bubble[data-priority="3"]')).toHaveCount(0, {
    timeout: 45000,
  });
  assert.ok(models.size >= 3, "Three initial avatars loaded");
  // 从身体拾取，用气泡验证真实模型已挂载，而不只核对下载状态。
  await page.mouse.move(470, 510);
  await expect(page.locator(".speech-1")).toContainText("舵机", {
    timeout: 10000,
  });
  await page.locator(".speech-1 input").fill("耳朵怎么运动？");
  await page.locator(".speech-1 select").selectOption("lin");
  await page.locator(".speech-1 .purple").click();
  await expect(page.locator(".speech-2")).toContainText("待回应", {
    timeout: 12000,
  });
  await page.locator(".speech-2 input").click();
  await expect(page.locator(".speech-2")).toContainText("手动接管");
  await page.locator(".speech-2 input").fill("先轻转，再回正");
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 30000 });
  await expect(page.locator(".speech-2 input")).toHaveValue(
    "先轻转，再回正",
  );
  await page.locator(".speech-2 .purple").click();
  await button("发言记录 ☰").click();
  await expect(page.locator(".records article")).toHaveCount(4);
  await expect(page.locator(".records article").last()).toContainText(
    "手动输入",
  );
  await expect(page.locator(".records article").last()).toContainText(
    "先轻转，再回正",
  );
  await button("收起 ×").click();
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
  await expect(page.getByRole("radio", { name: /火星科研穹顶/ })).toBeVisible();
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
    .filter({ hasText: "制作机器狗" })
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
  await expect(page.locator(".records")).toContainText("先轻转，再回正");
  const before = await page.locator(".records article").count();
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.locator(".slot-1 .identity").press("ArrowUp");
  await expect(page.getByRole("button", { name: "录音" })).toHaveCount(0);
  await page
    .locator(".speech-1")
    .getByRole("button", { name: "Agent 起草" })
    .click();
  await expect(page.locator(".student-draft")).toContainText("舵机");
  await page.getByRole("button", { name: "确认发送" }).click();
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  await expect(page.locator(".records article")).toHaveCount(before + 1);
  assert.deepEqual(api, [], "No backend requests in the static demo");
  assert.deepEqual(errors, [], "No uncaught browser errors");
  assert.deepEqual(failedResources, [], "All page and model resources loaded");
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  console.log(
    "PASS static demo: models, body hover, takeover, mention, reply, topics, projects, presets (classroom, mars, mars dome), persistence; zero API requests/errors",
  );
} finally {
  await browser.close();
}
