import { useEffect, useState } from "react";
import type { Member, Message } from "./contracts";
import { requestAI } from "./ai";
import { DEMO_ONLY } from "../config";
import { memberPositions } from "./memberSummary";
const cache = new Map<string, Promise<string>>();
export function MemberSummaryBubble({
  projectId,
  topicId,
  topic,
  member,
  messages,
  slot,
}: {
  projectId: string;
  topicId: string;
  topic: string;
  member: Member;
  messages: Message[];
  slot: string;
}) {
  const own = messages.filter((m) => m.author.id === member.id);
  const key = JSON.stringify([
    projectId,
    topicId,
    topic,
    member.id,
    own.map((m) => [m.id, m.kind, m.text]),
  ]);
  const [result, setResult] = useState<{
    key: string;
    text?: string;
    error?: string;
  }>({ key: "" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!own.length) {
      setResult({ key, text: "尚未在当前问题下发言。" });
      return;
    }
    if (DEMO_ONLY) {
      const points = memberPositions(own, member.id);
      setResult({ key, text: points.join(" ") || "尚未明确表达立场。" });
      return;
    }
    setResult({ key });
    let task = cache.get(key);
    if (!task) {
      task = requestAI("member-summary", { member, topic, messages: own }).then(
        (r) => r.text as string,
      );
      cache.set(key, task);
      if (cache.size > 100) cache.delete(cache.keys().next().value!);
      task.catch(() => cache.delete(key));
    }
    task.then(
      (text) => {
        if (alive) setResult({ key, text });
      },
      () => {
        if (alive)
          setResult({
            key,
            error: "AI 摘要暂不可用，请检查模型服务配置后重试。",
          });
      },
    );
    return () => {
      alive = false;
    };
  }, [key, retry]);
  const current = result.key === key ? result : undefined;
  return (
    <section
      className={"speech member-summary speech-" + slot}
      role="status"
      aria-label={member.name + "的观点与主张"}
    >
      <small>{member.name} · 观点与主张</small>
      <p>{current?.text || current?.error || "AI 正在综合该成员的全部发言…"}</p>
      {current?.error && (
        <button
          className="summary-retry"
          onClick={() => setRetry((n) => n + 1)}
        >
          重试摘要
        </button>
      )}
      <span className="member-summary-note">
        {own.length
          ? DEMO_ONLY
            ? "当前问题 · 本地观点摘录"
            : "当前问题 · AI 综合摘要"
          : "当前问题"}
      </span>
    </section>
  );
}
