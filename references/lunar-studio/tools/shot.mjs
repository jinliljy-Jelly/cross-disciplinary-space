// 连接已启动的 Chrome（远程调试端口）截图并收集控制台错误。
// 用法: node tools/shot.mjs <name> [--wait=ms] [--size=1920x1080] [--keys=L,P] [--eval="js"]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--')) || 'shot';
const opt = (key, def) => {
  const hit = args.find((a) => a.startsWith(`--${key}=`));
  return hit ? hit.slice(key.length + 3) : def;
};
const waitMs = Number(opt('wait', 5000));
const [w, h] = opt('size', '1920x1080').split('x').map(Number);
const keys = (opt('keys', '') || '').split(',').filter(Boolean);
const pressWait = Number(opt('pressWait', 3200));
const evalScript = opt('eval', '');
const outDir = path.resolve('shots');
await fs.mkdir(outDir, { recursive: true });

const browser = await puppeteer.connect({
  browserURL: 'http://127.0.0.1:9333',
  defaultViewport: { width: w, height: h, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));

await page.goto('http://localhost:5183/?capture=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((r) => setTimeout(r, waitMs));

const diag = await page.evaluate(() => {
  const canvas = document.getElementById('scene');
  const gl = canvas?.getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    webgl2: !!gl,
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.VERSION),
    canvas: canvas ? [canvas.width, canvas.height] : null,
    scene: !!window.__scene,
    dispatch: typeof window.dispatchSceneEvent === 'function',
  };
});

if (evalScript) {
  await page.evaluate(evalScript);
  await new Promise((r) => setTimeout(r, Number(opt('evalWait', 1800))));
}

for (const k of keys) {
  await page.keyboard.press(k);
}
if (keys.length) await new Promise((r) => setTimeout(r, pressWait));

await page.screenshot({ path: path.join(outDir, `${name}.png`) });
const fps = await page.evaluate(
  () =>
    new Promise((res) => {
      let n = 0;
      const t0 = performance.now();
      const tick = () => {
        n += 1;
        if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
        else res(n);
      };
      requestAnimationFrame(tick);
    }),
);

console.log(JSON.stringify({ diag, fps, logs: logs.slice(0, 40) }, null, 2));
await page.close();
await browser.disconnect();
