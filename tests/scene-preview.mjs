import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { exampleSceneV2 as exampleScene } from "../src/scene/examplesV2.ts";
import { mkdir } from "node:fs/promises";
const b = await chromium.launch({
  channel: "chromium",
  headless: true,
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"],
});
const page = await b.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let calls = 0,
  tripoPosts = 0;
let behavior = "success";
try {
  await page.route("**/api/tripo/projects/*", async (r) => {
    if (r.request().method() === "POST") tripoPosts++;
    await r.fulfill({ json: { status: "none" } });
  });
  await page.route("**/api/v1/ai/**", async (r) => {
    if (r.request().url().endsWith("/scene-compose")) {
      if (behavior === "fail") {
        await r.fulfill({
          status: 422,
          json: { error: "测试：候选场景校验失败" },
        });
        return;
      }
      if (behavior === "delay") {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        try {
          await r.abort();
        } catch {}
        return;
      }
      calls++;
      const input = r.request().postDataJSON();
      await r.fulfill({
        contentType: "application/x-ndjson",
        body:
          [
            ...["planning", "modeling", "checking"].map((stage) => ({
              type: "progress", stage, requestId: input.requestId, projectId: input.projectId,
            })),
            {
              type: "result",
              spec: exampleScene(calls === 1 ? "museum" : "garden", input.seed),
              requestId: input.requestId,
              projectId: input.projectId,
              warnings: [],
            },
          ]
            .map((e) => JSON.stringify(e))
            .join("\n") + "\n",
      });
    } else
      await r.fulfill({
        json: {
          text: "测试",
          ideas: [],
          positions: [],
          consensus: "尚未达成共识",
          next: "继续",
        },
      });
  });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:5174");
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page.getByRole("button", { name: "＋ 新建项目" }).click();
  await page.locator(".modal input").fill("博物馆组合测试");
  await page.locator(".modal textarea").fill("怎样组织展陈？");
  await page.getByRole("radio", { name: /结合项目内容创建场景/ }).click();
  await expect(page.locator(".mode select")).toHaveValue("offline");
  await page.getByRole("button", { name: "AI 生成并预览", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "确认并创建项目" }),
  ).toBeEnabled({ timeout: 15000 });
  assert.equal(calls, 1);
  await expect(page.locator(".project-control")).not.toContainText(
    "博物馆组合测试",
  );
  await page.waitForTimeout(3500);
  await mkdir("artifacts/scene-calibration", { recursive: true });
  await page.screenshot({
    path: "artifacts/scene-calibration/preview-museum.png",
  });
  await page.getByRole("button", { name: "AI 重新生成" }).click();
  await expect(page.locator(".composer-head h2")).toHaveText("生态交流庭院");
  await page.getByRole("button", { name: "确认并创建项目" }).click();
  await expect(page.locator(".project-control")).toContainText(
    "博物馆组合测试",
  );
  await expect(page.locator("main>.room")).toHaveAttribute(
    "data-scene-version",
    "2",
  );
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator("main>.room")).toHaveAttribute(
    "data-scene-version",
    "2",
  );
  assert.equal(calls, 2);
  assert.equal(tripoPosts, 0);
  await page.waitForTimeout(3000);
  await page.screenshot({
    path: "artifacts/scene-calibration/applied-garden.png",
  });

  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page
    .locator(".project-menu button")
    .filter({ hasText: "博物馆组合测试" })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "编辑项目", exact: true }).click();
  await page.getByRole("button", { name: "预览已保存场景" }).click();
  await expect(page.locator(".composer-head h2")).toHaveText("生态交流庭院");
  assert.equal(calls, 2);
  behavior = "fail";
  await page.getByRole("button", { name: "AI 重新生成" }).click();
  await expect(page.getByRole("alert")).toContainText("测试：候选场景校验失败");
  await expect(page.locator(".composer-head h2")).toHaveText("生态交流庭院");
  behavior = "delay";
  await page.getByRole("button", { name: "AI 重新生成" }).click();
  await page.getByRole("button", { name: "取消生成", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("已取消");
  await expect(
    page.getByRole("button", { name: "应用场景", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "返回修改" }).click();
  behavior = "fail";
  await page.getByLabel("场景描述", { exact: true }).fill("海底研究中心");
  await page.getByRole("button", { name: "AI 生成并预览" }).click();
  await expect(page.getByRole("alert")).toContainText("测试：候选场景校验失败");
  await expect(page.getByRole("button", { name: "应用场景" })).toBeDisabled();
  await page.getByRole("button", { name: "返回修改" }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.locator("main>.room")).toHaveAttribute(
    "data-scene-version",
    "2",
  );

  await expect(page.locator(".mode select")).toBeEnabled({ timeout: 15000 });
  await page.locator(".mode select").selectOption("offline");
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page.getByRole("button", { name: "＋ 新建项目" }).click();
  await page.locator(".modal input").fill("生态庭院");
  await page.locator(".modal textarea").fill("如何交流");
  await page.getByRole("radio", { name: /结合项目内容创建场景/ }).click();
  await page.getByRole("button", { name: "预览离线示例" }).click();
  await expect(page.locator(".composer-info")).toContainText("离线演示");
  assert.equal(calls, 2);
  assert.equal(tripoPosts, 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS preview isolation, regeneration, confirm, persistence, no automatic generation or Tripo calls",
  );
} finally {
  await b.close();
}
