// 双屏探针：验证 ?screens=1 双视口渲染 + 想法流迁移 + 玻璃双视角同步
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs/promises';

const FPS = 30;
const outDir = path.resolve('shots/probe-screens');
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333' });
const page = await browser.newPage();
await page.setViewport({ width: 2859, height: 1080, deviceScaleFactor: 1 });
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') logs.push('[console] ' + m.text());
});
await page.goto(`http://localhost:5183/?capture=1&step=1&preset=fast&screens=1&v=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await new Promise((r) => setTimeout(r, 10000));
for (let i = 0; i < 6; i += 1) await page.evaluate((dt) => window.__step(dt), 1 / FPS);

await page.evaluate(() => window.__scene.timeline.play());

const SAMPLES = [0.8, 2.2, 3.4, 4.3, 4.95];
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
      text: c.querySelector('.idea-text').textContent,
      lit: c.classList.contains('is-lit'),
    }));
    const bubble = [...document.querySelectorAll('.bubble')].find((b) => b.style.opacity === '1');
    return {
      elapsed: +window.__scene.timeline.elapsed.toFixed(2),
      chars: Object.fromEntries(
        [...window.__scene.characters.characters].map(([id, c]) => [id, c.root.visible]),
      ),
      zhuangLabel: [...document.querySelectorAll('.id-label')]
        .find((el) => el.textContent.includes('庄院士'))
        ?.style.transform?.slice(0, 40),
      rows,
      chips,
      bubble: bubble ? bubble.textContent.trim() : null,
      consensus: document.querySelector('.idea-consensus').classList.contains('is-shown'),
      labelsShown: document.querySelectorAll('.id-label.is-shown').length,
    };
  });
  await page.screenshot({ path: path.join(outDir, `t_${String(t).replace('.', '_')}.jpg`), type: 'jpeg', quality: 88 });
  console.log(`--- t=${t} ---`);
  console.log(JSON.stringify(state));
}
await page.close();
await browser.disconnect();
if (logs.length) console.log('errors:', logs.slice(0, 8));
console.log('done →', outDir);
