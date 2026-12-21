// 模拟器截图与交互验证
import { chromium } from "@playwright/test";
import { resolve } from "node:path";

const file = resolve("demo/stackchan-simulator.html");
const url = "file:///" + file.replace(/\\/g, "/");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1560, height: 1400 } });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));

await page.goto(url);
await page.waitForTimeout(600);

// 把 stage 改成并排，便于一屏看两台
await page.addStyleTag({ content: ".stage{flex-wrap:nowrap} .unit{flex:0 0 auto}" });
// 等布局稳定（flex 重排是异步的，不等会拿到过期坐标）
await page.waitForFunction(() => {
  const a = document.querySelectorAll(".unit")[0].getBoundingClientRect();
  const b = document.querySelectorAll(".unit")[1].getBoundingClientRect();
  return Math.abs(a.top - b.top) < 2; // 两台必须在同一行
});
await page.waitForTimeout(200);

const screenAt = (i) => page.locator(".screen").nth(i);
const tap = async (i, x, y) => {
  // 每次点击前实时取坐标，避免布局变化后用到旧值
  const b = await screenAt(i).boundingBox();
  if (!b) throw new Error(`找不到第 ${i} 块屏幕`);
  await page.mouse.click(b.x + (x / 320) * b.width, b.y + (y / 240) * b.height);
};

await page.screenshot({ path: "demo/shots/01-idle.png", fullPage: true });

// A 点"说话" → 录音态
await tap(0, 80, 195);
await page.waitForTimeout(1200);
await page.screenshot({ path: "demo/shots/02-recording.png", fullPage: true });

// 确认 B 被锁
const locked = await page.locator(".unit").nth(1).locator(".screen svg").textContent();
console.log("B 是否被锁:", locked.includes("对方正在说话") ? "是 ✓" : "否 ✗");

// 结束录音
await tap(0, 160, 200);
// 等软锁释放 + 锁遮罩消失（这一步不能省，否则 B 仍被遮罩挡住）
await page.waitForTimeout(1200);
const stillLocked = await page.locator(".unit").nth(1).locator(".screen svg").textContent();
console.log("录音结束后 B 是否仍被锁:", stillLocked.includes("对方正在说话") ? "是 ✗" : "否 ✓");

// B 点"让 agent" → 草稿态
await tap(1, 230, 195);
await page.waitForTimeout(500);
const bText = await page.locator(".unit").nth(1).locator(".screen svg").textContent();
console.log("B 草稿态文字:", bText.replace(/\s+/g, " ").slice(0, 120));
await page.screenshot({ path: "demo/shots/04-draft.png", fullPage: true });

// B 点"发送"
await tap(1, 230, 200);
await page.waitForTimeout(300);
await page.screenshot({ path: "demo/shots/05-sent.png", fullPage: true });

// A 犯困
await page.locator(".unit").first().locator('[data-act="sleep"]').click();
await page.waitForTimeout(600);
await page.screenshot({ path: "demo/shots/06-sleepy.png", fullPage: true });

console.log("\n控制台错误:", errors.length ? errors.join("\n") : "无");
await browser.close();
