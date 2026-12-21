// 探针：逐时刻验证 5s 同步时间轴（0-1 在场+连接中 → 1-2 接入 → 2-3 转向回应 → 3-5 讨论）
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs/promises';

const FPS = 30;
const outDir = path.resolve('shots/probe-sync');
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333' });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') logs.push('[console] ' + m.text());
});
await page.goto(`http://localhost:5183/?capture=1&step=1&preset=fast&v=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await new Promise((r) => setTimeout(r, 9000));
for (let i = 0; i < 6; i += 1) await page.evaluate((dt) => window.__step(dt), 1 / FPS);

// 开始播放
await page.evaluate(() => window.__scene.timeline.play());

// 关键时刻抓帧 + 状态采样
const SAMPLES = [0.1, 0.8, 1.2, 1.5, 2.2, 3.2, 4.0, 4.6, 4.95];
let lastT = 0;
for (const t of SAMPLES) {
  const steps = Math.round((t - lastT) * FPS);
  for (let i = 0; i < steps; i += 1) await page.evaluate((dt) => window.__step(dt), 1 / FPS);
  lastT = t;
  const state = await page.evaluate(() => {
    const s = window.__scene;
    const chars = {};
    for (const [id, c] of s.characters.characters) {
      chars[id] = { visible: c.root.visible, pos: c.root.position.toArray().map((v) => +v.toFixed(2)) };
    }
    const rows = [...document.querySelectorAll('.robot-row')].map((r) => ({
      id: r.dataset.id,
      status: r.querySelector('.robot-status').textContent,
      connecting: r.classList.contains('is-connecting'),
    }));
    const bubble = [...document.querySelectorAll('.bubble')].find((b) => b.style.opacity === '1');
    return {
      elapsed: +s.timeline.elapsed.toFixed(2),
      chars,
      rows,
      bubbleText: bubble ? bubble.textContent.trim() : null,
      labelsShown: [...document.querySelectorAll('.id-label.is-shown')].length,
    };
  });
  await page.screenshot({
    path: path.join(outDir, `t_${String(t).replace('.', '_')}.jpg`),
    type: 'jpeg',
    quality: 90,
  });
  console.log(`--- t=${t}s ---`);
  console.log(JSON.stringify(state));
}
await page.close();
await browser.disconnect();
if (logs.length) console.log('errors:', logs.slice(0, 8));
console.log('done →', outDir);
