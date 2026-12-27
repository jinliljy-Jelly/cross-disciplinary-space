import type {
  LibraryRecord,
  MemoryPreview,
  Message,
  Summary,
} from "./contracts";
import { messageSource } from "./contracts";

function brief(text: string, limit: number) {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length > limit
    ? chars.slice(0, limit - 1).join("") + "…"
    : chars.join("");
}

// 只保留本人在正式发言中明确认领的原话，建议、疑问和他人分工不能代替确认。
function commitment(statements: string[], quote: string) {
  for (const text of statements.slice().reverse()) {
    const sentences = text
      .split(/(?<=[。；！!?？;\n])/)
      .map((s) => s.trim().replace(/[。；！!;]$/, ""));
    for (const s of sentences) {
      if (
        !s ||
        /[?？]|不负责|不能|无法|暂不|能否|是否|如果|假如|建议|可以吗/.test(s)
      )
        continue;
      const match = s.match(
        /(?:^|[，,:：、])\s*((?:由我|我(?:来|会|将|先|负责|认领|承担|接手|可以负责|可以先|打算|计划|牵头|这边负责))[^。；！？]+)/,
      );
      if (!match) continue;
      const claim = match[1];
      if (
        /^我(?:先|来|会|将)(?:提|说|谈|讲|补充|回应|问|分享|解释|举|认为|觉得|把握)|不会|没法|无法|不接|不承担|过往|以前/.test(
          claim,
        )
      )
        continue;
      if (quote && claim.startsWith(quote) && quote.length >= 5)
        return brief(quote, 40);
      return brief(claim, 40);
    }
  }
  return "";
}

export function buildMemory(
  topic: string,
  summary: Summary,
  messages: Message[],
  ids: string[],
): MemoryPreview {
  const draft = summary.memory;
  const members: MemoryPreview["members"] = {};
  for (const id of ids) {
    // P8：只采信本人亲口说的发言。Agent 代笔（source=agent）是别人替他写的，
    // 不能当成真人的承诺写进协作记忆。
    const own = messages.filter(
      (m) =>
        m.kind === "statement" &&
        m.author.id === id &&
        messageSource(m) === "human",
    );
    const proposed = own.length ? draft?.members[id] : undefined;
    const task = commitment(
      own.map((m) => m.text),
      proposed?.task.trim() || "",
    );
    const keywords =
      (topic + " " + own.map((m) => m.text).join(" ")).match(
        /行为仿真|眼动实验|动线分析|空间布局|需求调研|结构设计|虚拟现实|VR|火星基地|原型设计/g,
      ) || [];
    const tags = [
      ...new Set(
        [
          ...(proposed?.tags ?? []),
          ...keywords,
          own[0]?.author.discipline,
          "协作设计",
          "讨论记录",
        ]
          .map((t) => t?.trim())
          .filter((t): t is string => !!t && t.length <= 8),
      ),
    ];
    // 保留一条可追溯的本人实践自述，不从团队结论推测个人技能。
    const observation = [...own].reverse().find(m =>
      /我(?:们)?(?:刚才|之前|已经|曾经|这次)?(?:试过|做过|学会|发现|测得|观察到|尝试了|完成了|用过|比较了)/.test(m.text)
      && !/[？?]|如果|假如/.test(m.text));
    members[id] = {
      ...(observation ? {reflection: brief(observation.text, 80)} : {}),
      task,
      tags: tags.slice(0, (proposed?.tags.length ?? 0) >= 3 ? 3 : 2),
    };
  }
  const noAgreement = /尚未达成共识|未形成共识/;
  const concise = draft?.consensus.trim() || summary.consensus;
  return {
    topic: brief(draft?.topic.trim() || topic, 25),
    consensus: brief(
      noAgreement.test(summary.consensus) && !noAgreement.test(concise)
        ? "尚未达成共识"
        : concise || "尚未达成共识",
      50,
    ),
    members,
  };
}

export function memoryFor(record: LibraryRecord, member: string) {
  const m = record.memory;
  return {
    topic: m?.topic || brief(record.topic, 25),
    consensus: m?.consensus || brief(record.consensus, 50),
    task: m?.members[member]?.task || "",
    tags: m?.members[member]?.tags || [],
  };
}

export function recentMemories(library: LibraryRecord[], member: string, since?: string) {
  return library
    .filter((r) => r.memberIds.includes(member) && (!since || r.savedAt > since))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, 3)
    .map((r) => {
      const { topic, consensus, task } = memoryFor(r, member);
      const reflection = r.memory?.members[member]?.reflection;
      return {
        topic,
        consensus,
        ...(reflection ? { positions: [reflection] } : {}),
        next: task ? "本人认领：" + task : "团队计划：" + brief(r.next, 60),
      };
    });
}
