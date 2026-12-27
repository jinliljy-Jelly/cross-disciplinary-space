import { messageSource, projectTopics, uid, type Project } from "./contracts";

export function clearRecords(p: Project): Project {
  const cleared: Project = {
    ...p, messages: [], ideas: [], relations: [],
    summary: { positions: [], consensus: "尚未达成共识", next: "围绕当前问题提出初步观点" },
  };
  // 新讨论使用独立的记忆保存键，保留旧资料库条目和问题列表顺序。
  const id = uid();
  cleared.contextSince = new Date().toISOString();
  cleared.topics = projectTopics(cleared).map(t =>
    t.id === (p.activeTopicId || "initial") ? { ...t, id } : t);
  cleared.activeTopicId = id;
  return cleared;
}

export function transcript(p: Project) {
  const sources = { human: "本人发言", agent: "AI 代笔", ai: "AI 成员" };
  const byId = new Map(p.messages.map((m, i) => [m.id, { number: i + 1, text: m.text }]));
  const lines = ["共构 · 发言记录", "项目：" + p.name, "讨论问题：" + p.topic,
    "发言数：" + p.messages.length];
  p.messages.forEach((m, i) => {
    const label = m.kind === "explanation" ? "AI 辅助解释" : sources[messageSource(m)];
    lines.push("", "【" + (i + 1) + "】" + m.author.name + " · " + m.author.discipline + " · " + label);
    if (m.reference) {
      const ref = byId.get(m.reference);
      lines.push(ref ? "引用第 " + ref.number + " 条：" + ref.text : "引用原文不可用");
    }
    lines.push(m.text);
    for (const c of m.citations ?? []) lines.push("资料：" + c.displayTitle + (c.url ? " " + c.url : ""));
  });
  return lines.join("\n").replace(/\r?\n/g, "\r\n");
}

export function downloadRecords(p: Project) {
  const blob = new Blob(["\uFEFF", transcript(p)], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  const title = (p.name + "-" + p.topic).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 80);
  link.download = "发言记录-" + title + "-" + new Date().toISOString().slice(0, 19).replace(/:/g, "-") + ".txt";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
