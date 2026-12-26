// 历史上下文可能使模型沿用旧称呼。仅清理新生成的文本，保留发言原文。
export function filterAutoMention(text: string): string {
  return text.replace(/@我/g, "").trim();
}
