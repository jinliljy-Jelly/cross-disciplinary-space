// 25s 同步时间轴探针：关键节点抓帧 + 状态采样（screens 双视口）
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs/promises';

const FPS = 30;
const outDir = path.resolve('shots/probe-sync25');
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333', protocolTimeout: 180000 });
const page = await browser.newPage();
await page.bringToFront();
await page.setViewport({ width: 2859, height: 1080, deviceScaleFactor: 1 });
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') logs.push('[console] ' + m.text());
});
await page.goto(`http://localhost:5183/?capture=1&step=1&preset=sync&screens=1&v=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await new Promise((r) => setTimeout(r, 10000));
for (let i = 0; i < 6; i += 1) await page.evaluate((dt) => window.__step(dt), 1 / FPS);

await page.evaluate(() => window.__scene.timeline.play());

const SAMPLES = [0.8, 5.0, 8.0, 9.6, 13.5, 15.0, 16.2, 17.5, 19.2, 20.4, 21.2, 23.5, 24.8];
let lastT = 0;
for (const t of SAMPLES) {
  const steps = Math.round((t - lastT) * FPS);
  for (let i = 0; i < steps; i += 1) await page.evaluate((dt) => window.__step(dt), 1 / FPS);
  lastT = t;
  const state = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.robot-row')].map((r) => ({
      id: r.dataset.id,
      status: r.querySelector('.robot-status').textContent,
    }));
    const chips = [...document.querySelectorAll('.idea-chip')].map((c) => ({
      t: c.querySelector('.idea-text').textContent.slice(0, 3),
      lit: c.classList.contains('is-lit'),
    }));
    const bubble = [...document.querySelectorAll('.bubble')].find((b) => b.style.opacity === '1');
    return {
      t: +window.__scene.timeline.elapsed.toFixed(1),
      vis: Object.fromEntries(
        [...window.__scene.characters.characters].map(([id, c]) => [id.slice(-2), c.root.visible ? 1 : 0]),
      ),
      labels: document.querySelectorAll('.id-label.is-shown').length,
      bubble: bubble ? bubble.textContent.trim() : null,
      lit: chips.filter((c) => c.lit).length,
      consensus: document.querySelector('.idea-consensus').classList.contains('is-shown'),
    };
  });
  // 截图偶发超时（大视口 + GPU 冷启动）→ 重试一次
  try {
    await page.screenshot({ path: path.join(outDir, `t_${String(t).replace('.', '_')}.jpg`), type: 'jpeg', quality: 85 });
  } catch {
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: path.join(outDir, `t_${String(t).replace('.', '_')}.jpg`), type: 'jpeg', quality: 85 });
  }
  console.log(JSON.stringify(state));
}
await page.close();
await browser.disconnect();
if (logs.length) console.log('errors:', logs.slice(0, 6));
console.log('done →', outDir);
