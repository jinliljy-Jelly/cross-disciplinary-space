import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chromium", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:5174");
  await page.locator(".name-tag").first().waitFor();
  await page.locator(".slot-1 .identity").press("ArrowUp");
  await page.locator(".speech-1 input").fill("机器狗怎样反馈？");
  await page.locator(".speech-1 select").selectOption("lin");
  await page.locator(".speech-1 .purple").click();
  await page.getByText("机器狗怎样反馈？",{exact:true}).first().waitFor();
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  assert.match(await page.locator(".records").innerText(), /机器狗怎样反馈/);
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.reload();
  await page.locator(".name-tag").first().waitFor();
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  assert.match(await page.locator(".records").innerText(), /机器狗怎样反馈/);
  await page.getByRole("button", { name: "收起 ×" }).click();
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page.getByRole("button", { name: "＋ 新建项目" }).click();
  await page.locator(".modal input").fill("校园空间改造");
  await page.locator(".modal textarea").fill("怎样降低交流门槛？");
  await page.getByRole("button", { name: "创建并进入 ↗" }).click();
  await page.waitForTimeout(14000);
  assert.equal(await page.locator(".name-tag").count(), 4);
  await page.getByRole("button", { name: "发言记录 ☰" }).click();
  assert.doesNotMatch(await page.locator(".records").innerText(), /机器狗怎样反馈/);
  assert.equal(errors.length, 0, errors.join(" | "));
  await page.screenshot({ path: "screen-tested.png" });
  console.log(
    "PASS role input, mention, persistence, new project isolation, no page errors",
  );
} finally {
  await browser.close();
}
