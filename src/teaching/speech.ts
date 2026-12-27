// P7：长气泡分句展示——纯前端处理，不改动消息模型。
// 按完整语义句（。！？；等）切分并合并为 2–3 个短气泡，不拆断句子内部。
export function splitSpeech(text: string, maxParts = 3): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const sentences = trimmed
    .split(/(?<=[。！？；!?;])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) return [trimmed];
  const per = Math.ceil(sentences.length / maxParts);
  const parts: string[] = [];
  for (let i = 0; i < sentences.length; i += per)
    parts.push(sentences.slice(i, i + per).join(""));
  return parts.slice(0, maxParts);
}

// 从末页消失开始计时。生成较慢时已过去的时间也计入停顿。
export function turnGapMs(text: string) {
  return Math.min(4000, 2500 + Math.max(0, text.trim().length - 30) * 20);
}

type Fits = (parts: string[], last: boolean) => boolean;

export function speechDuration(parts: string[], lastPage = true) {
  const reading = Math.max(4500, 1500 + parts.join("").length * 130);
  return reading + (lastPage ? 1500 : 0);
}

// 先保留完整段落，只有单段放不下时才按标点或可见行末拆开。
export function paginateSpeech(parts: string[], fits: Fits): string[][] {
  const pending = [...parts];
  const pages: string[][] = [];
  while (pending.length) {
    const page: string[] = [];
    while (pending.length && page.length < 3) {
      if (!fits([...page, pending[0]], pending.length === 1)) break;
      page.push(pending.shift()!);
    }
    if (page.length) {
      pages.push(page);
      continue;
    }

    const text = pending[0];
    const chars = Array.from(text);
    // 极小视口下只让无法再拆分的末页滚动，前面的正文仍正常翻页。
    if (
      !fits([chars[0]], false) ||
      (pending.length === 1 && fits([text], false) && !fits([chars[chars.length - 1]], true))
    ) {
      pages.push([pending.shift()!]);
      continue;
    }
    let lo = 1,
      hi = chars.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits([chars.slice(0, mid).join("")], false)) lo = mid;
      else hi = mid - 1;
    }
    const prefix = chars.slice(0, lo).join("");
    const cut =
      prefix.search(/[。！？；!?;][^。！？；!?;]*$/) + 1 ||
      prefix.search(/[，、,：:][^，、,：:]*$/) + 1 ||
      prefix.length;
    pages.push([text.slice(0, cut)]);
    pending[0] = text.slice(cut);
  }
  return pages;
}
