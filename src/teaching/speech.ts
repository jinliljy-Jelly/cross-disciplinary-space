// 沿用剧本的阅读时长和两句之间的自然停顿。
export function turnGapMs(text: string) {
  return Math.min(4000, 2500 + Math.max(0, text.trim().length - 30) * 20);
}

export function speechDuration(text: string) {
  return Math.max(4500, 1500 + text.length * 130) + 1500;
}
