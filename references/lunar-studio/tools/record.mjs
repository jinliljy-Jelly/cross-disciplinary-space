// P3 正式演示录制：确定性逐帧捕获（30fps × 30s = 900 帧）+ ffmpeg 合成 MP4。
// 前置：静态服务器运行中 + Chrome 远程调试端口 9333。
// 用法: node tools/record.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

const args = process.argv.slice(2);
const FPS = 30;
// --preset=fast(5s) | sync(25s 现实接入同步版) | full(28s)
const PRESET = args.includes('--preset=fast') ? 'fast' : args.includes('--preset=sync') ? 'sync' : 'full';
// --dual：双屏模式（?screens=1）一次录制，同一帧裁出两个视口 → front.mp4 + left.mp4
// 严格逐帧同步（同一 renderer 同一 tick 渲染的两个相机）。
const DUAL = args.includes('--dual');
const LEAD_S = PRESET === 'full' ? 1.0 : 0;
const DUR = PRESET === 'fast' ? 5 : PRESET === 'sync' ? 25 : 28;
const TAIL_S = PRESET === 'full' ? 1.0 : 0;
const TOTAL = Math.round((LEAD_S + DUR + TAIL_S) * FPS);
// --out=xxx.mp4 覆盖默认输出名（如多屏适配的 front.mp4），默认行为不变
const OUT_HIT = args.find((a) => a.startsWith('--out='));
const OUT_FILE = OUT_HIT
  ? OUT_HIT.split('=')[1]
  : DUAL
    ? 'front.mp4'
    : PRESET === 'fast'
      ? 'demo-5s.mp4'
      : 'demo-28s.mp4';
const VIEW = { leftW: 939, frontW: 1920, h: 1080 };

const outDir = path.resolve(DUAL ? 'shots/frames-dual' : PRESET === 'fast' ? 'shots/frames5' : 'shots/frames');
await fs.rm(outDir, { recursive: true, force: true });
if (DUAL) {
  await fs.mkdir(path.join(outDir, 'front'), { recursive: true });
  await fs.mkdir(path.join(outDir, 'left'), { recursive: true });
} else {
  await fs.mkdir(outDir, { recursive: true });
}

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333' });
// 清理历史残留 tab：多个后台 WebGL 上下文会挤占 GPU，导致合成器丢帧 / 截图陈旧
for (const old of await browser.pages()) {
  if ((await old.url()).startsWith('http://localhost:5183')) await old.close().catch(() => {});
}
const page = await browser.newPage();
await page.bringToFront(); // 激活 tab，避免后台节流
await page.setViewport(
  DUAL
    ? { width: VIEW.leftW + VIEW.frontW, height: VIEW.h, deviceScaleFactor: 1 }
    : { width: 1920, height: 1080, deviceScaleFactor: 1 },
);
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(`http://localhost:5183/?capture=1&step=1&preset=${PRESET}${DUAL ? '&screens=1' : ''}&v=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await new Promise((r) => setTimeout(r, 9000));

// 预热：渲染若干帧完成 shader 编译
for (let i = 0; i < 6; i += 1) {
  await page.evaluate((dt) => window.__step(dt), 1 / FPS);
}

const PLAY_FRAME = Math.round(LEAD_S * FPS);
// 双屏裁切区域：左段 = left 视口，右段 = front 视口（同一渲染帧）
const CLIPS = DUAL
  ? [
      { name: 'front', clip: { x: VIEW.leftW, y: 0, width: VIEW.frontW, height: VIEW.h } },
      { name: 'left', clip: { x: 0, y: 0, width: VIEW.leftW, height: VIEW.h } },
    ]
  : [{ name: 'single', clip: undefined }];
const t0 = Date.now();
for (let f = 0; f < TOTAL; f += 1) {
  if (f === PLAY_FRAME) {
    await page.evaluate(() => window.__scene.timeline.play());
  }
  await page.evaluate((dt) => window.__step(dt), 1 / FPS);
  for (const { name, clip } of CLIPS) {
    const dir = DUAL ? path.join(outDir, name) : outDir;
    await page.screenshot({
      path: path.join(dir, `f_${String(f).padStart(4, '0')}.jpg`),
      type: 'jpeg',
      quality: 92,
      captureBeyondViewport: false,
      optimizeForSpeed: true,
      clip,
    });
  }
  if (f % 90 === 0) {
    const secs = ((Date.now() - t0) / 1000).toFixed(0);
    console.log(`frame ${f}/${TOTAL} (${secs}s)`);
  }
}
await page.close();
await browser.disconnect();
console.log('frames done, encoding mp4...');

const encode = (frameDir, outFile) => {
  const resolved = path.resolve(outFile);
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-framerate',
      String(FPS),
      '-i',
      path.join(frameDir, 'f_%04d.jpg'),
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      resolved,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  console.log('video done:', resolved);
  return resolved;
};

if (DUAL) {
  encode(path.join(outDir, 'front'), OUT_FILE || 'front.mp4');
  // left 视口宽 939 为奇数，yuv420p 要求偶数宽 → 裁去最右一列（938×1080）
  const leftResolved = path.resolve('left.mp4');
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-framerate',
      String(FPS),
      '-i',
      path.join(outDir, 'left', 'f_%04d.jpg'),
      '-vf',
      'crop=938:1080:0:0',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      leftResolved,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  console.log('video done:', leftResolved);
} else {
  encode(outDir, OUT_FILE);
}
if (logs.length) console.log('page errors:', logs.slice(0, 5));
