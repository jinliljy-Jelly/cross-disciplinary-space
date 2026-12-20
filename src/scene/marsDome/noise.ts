// 轻量确定性噪声工具：地形、砂石分布与程序化贴图共用。
// 移植自 references/lunar-studio/src/utils/noise.js，保持相同种子与算法。

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export function fbm2(
  x: number,
  y: number,
  octaves = 5,
  gain = 0.5,
  lacunarity = 2.03,
) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise2(fx, fy) * amp;
    norm += amp;
    amp *= gain;
    fx = fx * lacunarity + 13.7;
    fy = fy * lacunarity + 71.3;
  }
  return sum / norm;
}

export function ridged2(
  x: number,
  y: number,
  octaves = 4,
  gain = 0.5,
  lacunarity = 2.1,
) {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(valueNoise2(fx, fy) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= gain;
    fx = fx * lacunarity + 3.1;
    fy = fy * lacunarity + 17.9;
  }
  return sum / norm;
}

export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
