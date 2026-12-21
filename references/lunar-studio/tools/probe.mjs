// 可复用探针：截图 + 收集错误 + 可选执行 JS
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--')) || 'probe';
const opt = (key, def) => {
  const hit = args.find((a) => a.startsWith(`--${key}=`));
  return hit ? hit.slice(key.length + 3) : def;
};
const waitMs = Number(opt('wait', 6000));
const evalScript = opt('eval', '');
const evalWait = Number(opt('evalWait', 1500));
const [w, h] = opt('size', '1920x1080').split('x').map(Number);
const outDir = path.resolve('shots');
await fs.mkdir(outDir, { recursive: true });

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333' });
const page = await browser.newPage();
await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http${r.status()}] ${r.url()}`); });

await page.goto('http://localhost:5183/?capture=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((r) => setTimeout(r, waitMs));

if (evalScript) {
  await page.evaluate(evalScript);
  await new Promise((r) => setTimeout(r, evalWait));
}
await page.screenshot({ path: path.join(outDir, `${name}.png`) });
console.log(JSON.stringify({ logs: logs.slice(0, 30) }, null, 2));
await page.close();
await browser.disconnect();
