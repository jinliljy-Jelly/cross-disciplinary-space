import { useEffect, useState } from "react";
import { localSummary, requestAI, type Mode } from "./ai";
import { useStore } from "./store";
import type {
  Idea,
  IdeaRelation,
  Message,
  Project,
  Summary,
} from "./contracts";

function statements(messages: Message[]) {
  return messages.filter(
    (m) => m.kind === "statement" && !/[?？]$/.test(m.text.trim()),
  );
}

function trace(
  messages: Message[],
  extracted?: Pick<Idea, "title" | "sourceMessageIds">[],
) {
  const eligible = statements(messages);
  const byId = new Map(eligible.map((m) => [m.id, m]));
  const ideas = new Map<string, Idea>();
  for (const x of extracted ??
    eligible.map((m) => ({ title: m.text, sourceMessageIds: [m.id] }))) {
    const title = x.title.trim();
    const sources = x.sourceMessageIds.filter((id) => byId.has(id));
    if (!sources.length || !title) continue;
    const existing = ideas.get(title);
    if (existing)
      existing.sourceMessageIds = [
        ...new Set([...existing.sourceMessageIds, ...sources]),
      ];
    else
      ideas.set(title, {
        id: sources[0] + "-" + ideas.size,
        title,
        sourceMessageIds: sources,
        status: "proposed",
      });
  }
  const relations: IdeaRelation[] = [];
  for (const m of messages) {
    const source = m.reference || m.replyTo;
    if (!source || !messages.some((x) => x.id === source)) continue;
    const type = /质疑|反对|不同意|不赞成|不支持|但是|[？?]$/.test(m.text)
      ? "challenge"
      : /同意|赞同|赞成|支持/.test(m.text)
        ? "support"
        : "supplement";
    relations.push({ source, target: m.id, type });
  }
  return { ideas: [...ideas.values()], relations };
}

export function useMeeting(
  p: Project | undefined,
  mode: Mode,
  scripted?: (messages: Message[]) => Summary,
) {
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const last = p?.messages.at(-1);
  const pending = !!last?.turnId && p?.summarizedThrough !== last.id;
  useEffect(() => {
    setError("");
    if (!p || !pending || !last) return;
    const signal = new AbortController();
    const { messages, topic, themeChoice } = p;
    const input = { messages: messages.slice(-300), topic };
    async function update() {
      try {
        const [summary, result]: [Summary, { ideas: Idea[] } | undefined] =
          mode === "live" && !scripted
            ? await Promise.all([
                requestAI("summary", input, signal.signal),
                requestAI("ideas", input, signal.signal),
              ])
            : [
                scripted ? scripted(messages) : localSummary(statements(messages), themeChoice === "mars-dome"),
                undefined,
              ];
        if (signal.signal.aborted) return;
        const analysis = trace(messages, result?.ideas);
        useStore.getState().patch(p!.id, (now) =>
          now.messages !== messages
            ? now
            : {
                ...now,
                ...analysis,
                summary,
                summarizedThrough: last!.id,
              },
        );
      } catch {
        if (!signal.signal.aborted) setError("摘要更新失败，已保留上一版。");
      }
    }
    const timer = setTimeout(update, mode === "live" ? 700 : 0);
    return () => {
      clearTimeout(timer);
      signal.abort();
    };
  }, [p?.id, p?.activeTopicId, p?.messages, p?.themeChoice, pending, mode, retry, scripted]);
  return {
    updating: pending && !error,
    error,
    retry: () => setRetry((n) => n + 1),
  };
}
