import type { Message } from "./contracts";

/** Extract recent declarative sentences without assigning questions or AI explanations as positions. */
export function memberPositions(
  messages: Message[],
  memberId: string,
): string[] {
  const points: string[] = [];
  for (const message of messages) {
    if (message.author.id !== memberId || message.kind !== "statement")
      continue;
    for (const raw of message.text.match(/[^。！？!?\n]+[。！？!?]?/g) || []) {
      const sentence = raw.trim();
      if (
        !sentence ||
        /[？?]$/.test(sentence) ||
        /^(请问|为什么|如何|怎么|什么|是否|能否|可以解释|帮我解释|@)/.test(
          sentence,
        )
      )
        continue;
      const previous = points.indexOf(sentence);
      if (previous >= 0) points.splice(previous, 1);
      points.push(sentence);
    }
  }
  return points.slice(-3);
}
