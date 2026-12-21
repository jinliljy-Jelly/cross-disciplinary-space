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
