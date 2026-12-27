import type { Message } from "./contracts";

export function allowAutoMention(messages: Message[], opening = false): boolean {
  let round = 0;
  let last: number | undefined;
  for (const message of messages) {
    if (message.author.kind === "user" && message.kind === "statement") round++;
    if (message.autoMention) last = round;
  }
  return !opening && round > 0 && (last === undefined || round - last >= 10);
}

export function filterAutoMention(text: string, allowed: boolean): string {
  return allowed ? text : text.replace(/@我/g, "").trim();
}
