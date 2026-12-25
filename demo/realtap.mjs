// 模拟真人点击：按下与抬起之间有间隔，验证按钮是否可点
// 这是之前 bug 的核心复现场景：每帧重建 DOM 会让 mousedown/mouseup
// 落在不同节点上，click 永不触发
import { chromium } from "@playwright/test";
import { resolve } from "node:path";

const url = "file:///" + resolve("demo/stackchan-simulator.html").replace(/\\/g, "/");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1560, height: 1100 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

await page.goto(url);
await page.waitForTimeout(500);
await page.addStyleTag({ content: ".stage{flex-wrap:nowrap}" });
await page.waitForFunction(() => {
  const a = document.querySelectorAll(".unit")[0].getBoundingClientRect();
  const b = document.querySelectorAll(".unit")[1].getBoundingClientRect();
  return Math.abs(a.top - b.top) < 2;
});

/** 真人点击：按下 → 停留 ms → 抬起 */
async function realTap(idx, x, y, holdMs = 150) {
  const box = await page.locator(".screen").nth(idx).boundingBox();
  const cx = box.x + (x / 320) * box.width;
  const cy = box.y + (y / 240) * box.height;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
  await page.waitForTimeout(150);
}

// 状态栏文案是"表情"，判断模式要看具体图层内容
const modeText = async (idx) =>
  page.locator(".unit").nth(idx).locator(".unit-status").textContent();

const stateOf = async (idx) =>
  page.evaluate((i) => {
    const s = document.querySelectorAll(".screen")[i];
    if (s.querySelector(".lyr-draft-title").innerHTML.trim()) return "draft";
    // 录音态的标志是状态栏出现 REC，而不是音量条（音量条已按设计移除）
    const st = s.querySelector(".lyr-status").textContent;
    if (st.includes("REC")) return "recording";
    return "idle";
  }, idx);

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "✓" : "✗"} ${name}${extra ? "  " + extra : ""}`);
};

check("初始为待机", (await stateOf(0)) === "idle");

await realTap(0, 80, 195, 180);
check("慢速点「说话」→ 录音", (await stateOf(0)) === "recording", await modeText(0));

const bText = await page.locator(".unit").nth(1).locator(".screen svg").textContent();
check("B 显示对方正在说话", bText.includes("对方正在说话"));

await realTap(0, 160, 200, 180);
check("慢速点「松手结束」→ 待机", (await stateOf(0)) === "idle", await modeText(0));

await page.waitForTimeout(700);
await realTap(1, 230, 195, 180);
check("慢速点「让 agent」→ 草稿", (await stateOf(1)) === "draft", await modeText(1));

await realTap(1, 230, 200, 180);
check("慢速点「发送」→ 待机", (await stateOf(1)) === "idle", await modeText(1));

await page.waitForTimeout(500);
await realTap(0, 80, 195, 400);
check("长按 400ms 也能触发", (await stateOf(0)) === "recording", await modeText(0));

await page.screenshot({ path: "demo/shots/10-realtap.png", fullPage: true });

const passed = results.filter((r) => r.ok).length;
console.log(`\n结果: ${passed}/${results.length} 通过`);
console.log("JS 错误:", errors.length ? errors.join(" | ") : "无");
await browser.close();
process.exit(passed === results.length && errors.length === 0 ? 0 : 1);
