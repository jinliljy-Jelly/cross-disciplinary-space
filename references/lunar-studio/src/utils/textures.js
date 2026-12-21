// 程序化贴图：全部在运行时用 Canvas 生成，不依赖任何外部美术资产。
import * as THREE from 'three';
import { mulberry32, fbm2, clamp } from './noise.js';

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function toTexture(canvas, repeat = 1, anisotropy = 4) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 外星土壤的亮度细节层：接近中性灰，供顶点色叠加，避免与色相双重相乘导致过暗
export function createRegolithDetail(size = 1024) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(9173);
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * 6;
      const v = (y / size) * 6;
      const f = fbm2(u * 4.5, v * 4.5, 4);
      const g = fbm2(u * 17 + 30, v * 17 + 12, 3);
      const grain = rand();
      // 亮度集中在 0.78–1.08，保持明亮的同时有砂砾层理
      const l = 0.84 + (f - 0.5) * 0.2 + (g - 0.5) * 0.16 + (grain - 0.5) * 0.1;
      const val = clamp(l, 0, 1) * 255;
      const i = (y * size + x) * 4;
      img.data[i] = val;
      img.data[i + 1] = val;
      img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // 小石子：亮/暗微点，提供近景尺度参照
  for (let i = 0; i < 3200; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.5 + rand() * 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(90,66,52,0.20)' : 'rgba(255,246,232,0.20)';
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 外星土壤：暖色砂砾 + 细碎石子 + 轻微起伏明暗
export function createRegolithTexture(palette, size = 1024) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(9173);
  const img = ctx.createImageData(size, size);
  const { sand, dust, grit } = palette;
  const c1 = new THREE.Color(sand);
  const c2 = new THREE.Color(dust);
  const c3 = new THREE.Color(grit);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * 6;
      const v = (y / size) * 6;
      const f = fbm2(u * 4.5, v * 4.5, 4);
      const g = fbm2(u * 18 + 30, v * 18 + 12, 3);
      const t = clamp(f * 0.72 + g * 0.4, 0, 1);
      const n = 0.86 + rand() * 0.16;
      const col = c1.clone().lerp(c2, clamp((t - 0.35) * 1.7, 0, 1)).lerp(c3, clamp((g - 0.62) * 2.4, 0, 1));
      const i = (y * size + x) * 4;
      img.data[i] = clamp(col.r * n, 0, 1) * 255;
      img.data[i + 1] = clamp(col.g * n, 0, 1) * 255;
      img.data[i + 2] = clamp(col.b * n, 0, 1) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // 散落的小石子高光 / 阴影，增加近景质感
  for (let i = 0; i < 2600; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(84,52,38,0.22)' : 'rgba(228,196,164,0.16)';
    ctx.fill();
  }
  return toTexture(canvas, 26, 8);
}

// 室内微磨石地面：无缝的暖灰整体面层，不做网格瓷砖
export function createFloorTexture(size = 1024) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(4211);
  const img = ctx.createImageData(size, size);
  const base = new THREE.Color('#cfc8bd');
  const warm = new THREE.Color('#ddd4c6');
  const cool = new THREE.Color('#bdb8b0');
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const f = fbm2((x / size) * 3.2, (y / size) * 3.2, 5);
      const n = 0.94 + rand() * 0.08;
      const col = base.clone().lerp(warm, clamp((f - 0.4) * 1.6, 0, 1)).lerp(cool, clamp((0.62 - f) * 1.1, 0, 1));
      const i = (y * size + x) * 4;
      img.data[i] = clamp(col.r * n, 0, 1) * 255;
      img.data[i + 1] = clamp(col.g * n, 0, 1) * 255;
      img.data[i + 2] = clamp(col.b * n, 0, 1) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // 细微骨料
  for (let i = 0; i < 5200; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.4 + rand() * 1.3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,252,246,0.35)' : 'rgba(120,112,102,0.13)';
    ctx.fill();
  }
  return toTexture(canvas, 5, 8);
}

// 石材（外廊、桌面、基座）
export function createStoneTexture(color = '#d8d3c9', size = 512) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(777);
  const img = ctx.createImageData(size, size);
  const c = new THREE.Color(color);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const f = fbm2((x / size) * 5, (y / size) * 5, 4);
      const n = 0.9 + f * 0.16 + rand() * 0.05;
      const i = (y * size + x) * 4;
      img.data[i] = clamp(c.r * n, 0, 1) * 255;
      img.data[i + 1] = clamp(c.g * n, 0, 1) * 255;
      img.data[i + 2] = clamp(c.b * n, 0, 1) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(canvas, 3, 4);
}

// 织物 / 软包表面
export function createFabricTexture(color = '#c9b8a4', size = 256) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(3319);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 14000; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(x, y, 1.35, 1.35);
  }
  return toTexture(canvas, 4, 2);
}
