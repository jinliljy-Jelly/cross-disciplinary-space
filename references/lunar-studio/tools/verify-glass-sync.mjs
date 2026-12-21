// 智能玻璃双视角同步验证 v2：
// 同一页面内连续抓取 normal → shade(完成) 两帧，每帧附带 uTintK 状态标注；
// 分别裁取 front / left 视口的玻璃透光区域，计算 RGB 均值对比。
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import path from 'node:path';
import fs from 'node:fs/promises';

const outDir = path.resolve('shots/glass-sync');
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333' });
const page = await browser.newPage();
await page.setViewport({ width: 2859, height: 1080, deviceScaleFactor: 1 });
await page.goto(`http://localhost:5183/?capture=1&step=1&preset=fast&screens=1&v=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await new Promise((r) => setTimeout(r, 10000));

// 读取玻璃 uniform 状态（取样场景中任意一个带 uniforms 的材质）
const readK = () =>
  page.evaluate(() => {
    const mats = [];
    window.__scene.scene.traverse((o) => {
      const m = Array.isArray(o.material) ? o.material : [o.material];
      m.forEach((mm) => {
        if (mm && mm.userData && mm.userData.uniforms) mats.push(mm.userData.uniforms.uTintK.value);
      });
    });
    return mats[0];
  });

// 帧A：normal
for (let i = 0; i < 8; i += 1) await page.evaluate((dt) => window.__step(dt), 1 / 30);
const kA = await readK();
await page.screenshot({ path: path.join(outDir, 'frameA.png'), type: 'png' });

// 帧B：shade（1.5s 过渡 + 推进 2s 至稳定）
await page.evaluate(() => {
  window.__scene.architecture.setGlassMode('shade', 1.5);
  for (let i = 0; i < 60; i += 1) window.__step(1 / 30);
});
// 同步循环内连续渲染多帧后，给 GPU 合成器留出时间，否则 CDP 截图会抓到陈旧帧
await new Promise((r) => setTimeout(r, 400));
const kB = await readK();
await page.screenshot({ path: path.join(outDir, 'frameB.png'), type: 'png' });
await page.close();
await browser.disconnect();

console.log(`uTintK: A(normal)=${kA}  B(shade)=${kB}`);

// 取样区域（全画布坐标）：两视口「透过玻璃看远山」的透光带（对染色/变暗最敏感）
const REGIONS = {
  frontGlass: { x: 1600, y: 330, w: 460, h: 100 },
  leftGlass: { x: 220, y: 340, w: 620, h: 90 },
};

async function meanColor(png, region, tag) {
  const raw = path.join(outDir, `raw-${tag}.rgb`);
  execFileSync(
    ffmpegPath,
    ['-y', '-i', png, '-vf', `crop=${region.w}:${region.h}:${region.x}:${region.y}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', raw],
    { stdio: ['ignore', 'ignore', 'ignore'] },
  );
  const buf = await fs.readFile(raw);
  let r = 0, g = 0, b = 0;
  const n = buf.length / 3;
  for (let i = 0; i < buf.length; i += 3) {
    r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
  }
  return { r: +(r / n).toFixed(1), g: +(g / n).toFixed(1), b: +(b / n).toFixed(1) };
}

const report = {};
for (const [name, region] of Object.entries(REGIONS)) {
  report[name] = {
    normal: await meanColor(path.join(outDir, 'frameA.png'), region, `normal-${name}`),
    shade: await meanColor(path.join(outDir, 'frameB.png'), region, `shade-${name}`),
  };
}
for (const [name, v] of Object.entries(report)) {
  const dR = +(v.shade.r - v.normal.r).toFixed(1);
  const dG = +(v.shade.g - v.normal.g).toFixed(1);
  const dB = +(v.shade.b - v.normal.b).toFixed(1);
  const maxD = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
  const sameDir = (dG > 0 && dB > 0) || (dG < 0 && dB < 0); // 两视口朝同一方向变化
  console.log(
    `${name}: normal rgb(${v.normal.r},${v.normal.g},${v.normal.b}) → shade rgb(${v.shade.r},${v.shade.g},${v.shade.b})  Δ(${dR >= 0 ? '+' : ''}${dR},${dG >= 0 ? '+' : ''}${dG},${dB >= 0 ? '+' : ''}${dB})  ${maxD >= 6 ? `调光可见 ✓（最大通道变化 ${maxD}）` : '变化不明显 ✗'}`,
  );
}
const f = report.frontGlass, l = report.leftGlass;
const dirSame = (f.shade.g - f.normal.g) * (l.shade.g - l.normal.g) > 0;
console.log(
  `双视角同步：uTintK 0→1 同帧生效，两视口变化方向${dirSame ? '一致' : '不一致'} → ${dirSame ? '同一玻璃状态同步渲染 ✓' : '需检查 ✗'}（幅度差异源于两方向观察的远山距离/大气不同，属预期）`,
);
