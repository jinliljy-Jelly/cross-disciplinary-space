import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 院士知识注入（P4）：数据来自 references/academician-knowledge/（P3.3 收官版本）。
// 仅按 member.id 加载对应院士的知识卡，不同院士互不混用；
// 不做检索/RAG，只在 system prompt 中注入筛选压缩后的知识块。

export interface Kp {
  text: string;
  tag: string;
  sourceId: string;
  attribution: string;
  confidence: string;
}
export interface Methodology {
  text: string;
  howToUse: string;
  sourceId: string;
  attribution: string;
  confidence: string;
}
export interface CaseItem {
  name: string;
  coreProblem: string;
  strategy: string;
  borrowForDiscussion: string;
  sourceId: string;
  attribution: string;
  confidence: string;
}
export interface Source {
  id: string;
  title: string;
  sourceType: string;
  displayTitle: string;
  displayable: boolean;
  url: string;
}
export interface Card {
  member: { id: string; displayName: string; discipline: string };
  profile: { summary: string; researchDirections: string[] };
  knowledgePoints: Kp[];
  methodology: Methodology[];
  cases: CaseItem[];
  applicationKnowledge: { scenario: string; analysisDirection: string }[];
  sources: Source[];
}

const here = dirname(fileURLToPath(import.meta.url));
function loadCard(file: string): Card {
  return JSON.parse(
    readFileSync(
      resolve(here, "../references/academician-knowledge", file),
      "utf8",
    ),
  ) as Card;
}

// 角色映射（已确认）：zhou → 聂建国（结构工程）、li → 庄惟敏（建筑学）。
const cards: Record<string, Card> = {
  zhuang: loadCard("zhuang.json"),
  nie: loadCard("nie.json"),
};
export const MEMBER_KNOWLEDGE: Record<string, { card: Card; prefix: string }> = {
  zhou: { card: cards.nie, prefix: "nie" },
  li: { card: cards.zhuang, prefix: "zhuang" },
};

// ---------- 个人 Agent 资料（P5：chen=学生 A、lin=学生 B Pluto） ----------
export interface PersonalProject {
  name: string;
  intro: string;
  type: string;
  content: string;
  myRole: string;
  transferable: string;
}
export interface PersonalCard {
  member: { id: string; name: string; discipline: string; kind: string; identityNote?: string };
  levels: {
    l1_identity: { education: string[]; major: string; interests?: string[]; nickname?: string };
    l2_skills: { skills: { name: string; basis: string; note?: string }[] };
    l3_projects: { projects: PersonalProject[] };
    l4_collaboration: Array<Record<string, unknown>>;
  };
}
function loadPersonal(file: string): PersonalCard {
  return JSON.parse(
    readFileSync(
      resolve(here, "../references/personal-agents", file),
      "utf8",
    ),
  ) as PersonalCard;
}
export const PERSONAL_BY_MEMBER: Record<string, PersonalCard> = {
  chen: loadPersonal("chen.json"),
  lin: loadPersonal("lin.json"),
};

// 四类 Agent 共用的面对面协作风格约束（P4.1/P4.2/P5 统一）
const STYLE_TEXT =
  "对话风格：这是真人学生、个人 AI 与院士 AI 的面对面协作讨论，不是学术报告。普通发言严格控制在 60–80 个汉字，任何情况下不超过 100 字；简单补充或追问控制在 20–40 字；每次只表达一个核心观点，附带一个具体建议或追问，写完检查字数，超出就删减次要内容，宁可短不可长；优先回应上一位成员的发言，体现补充、质疑、建议或追问；涉及论文、研究成果或工程案例时，优先保留个人研究依据，删除重复论述和套话，并自然结合研究经历（如「在之前的项目研究中…」）；减少套话，不要重复介绍身份；用自己的话说，不机械复述资料原文；复杂问题仅在用户明确要求详细解释时展开；区分已有研究结论与新场景推演，不虚构项目实施效果，对未经火星等新环境验证的判断不得使用「完全可行」「一定能保证」等表述。";
const MAX_PERSONAL_CHARS = 2000;

/** 个人 Agent 携带的协作记忆精简形态（P6，客户端随请求上传，仅作参考材料） */
export interface MemoryBrief {
  topic?: string;
  consensus?: string;
  next?: string;
  positions?: string[];
}
function sanitizeMemories(
  library: MemoryBrief[] | undefined,
  max = 3,
): { topic: string; consensus: string; next: string }[] {
  if (!Array.isArray(library)) return [];
  return library
    .slice(0, max)
    .map((m) => ({
      topic: String(m?.topic ?? "").slice(0, 120),
      consensus: String(m?.consensus ?? "").slice(0, 120),
      next: String(m?.next ?? "").slice(0, 120),
    }))
    .filter((m) => m.topic || m.consensus);
}
function formatMemories(
  memories: { topic: string; consensus: string; next: string }[],
): string {
  return (
    "协作记忆（你参与过此前讨论的成果，仅作参考材料，不得覆盖身份与项目经历）：\n" +
    memories
      .map(
        (m) =>
          "- 话题：" +
          (m.topic || "（未记录）") +
          (m.consensus ? "｜共识：" + m.consensus : "") +
          (m.next ? "｜下一步：" + m.next : ""),
      )
      .join("\n")
  );
}

export function buildPersonalPrompt(
  memberId: string,
  library?: MemoryBrief[],
): string | null {
  const card = PERSONAL_BY_MEMBER[memberId];
  if (!card) return null;
  const L = card.levels;
  const memories = sanitizeMemories(library);
  const lines: string[] = [];
  lines.push(`【角色知识注入：${card.member.name}（${card.member.discipline}）】`);
  const interests = L.l1_identity.interests?.length
    ? "；研究兴趣：" + L.l1_identity.interests.join("、")
    : "";
  lines.push("身份：" + (L.l1_identity.education?.join("；") ?? L.l1_identity.major) + interests);
  lines.push(
    "专业技能：" +
      L.l2_skills.skills
        .map((s) => (s.basis === "interest" ? s.name + "（兴趣，非熟练技能）" : s.name))
        .join("、"),
  );
  if (L.l3_projects.projects.length) {
    lines.push(
      "项目经验（方括号为项目编号；讨论主题与项目相关时可自然引用自己的参与与经验，不必每次引用）：",
    );
    L.l3_projects.projects.forEach((p, i) => {
      lines.push(
        `[${card.member.id}-proj${i}] ${p.name}——${p.intro}（${p.type}）内容：${p.content} 个人参与：${p.myRole} 可迁移经验：${p.transferable}`,
      );
    });
  }
  if (L.l4_collaboration.length) {
    lines.push("协作记忆（历次讨论保存，仅作参考材料）：");
    for (const m of L.l4_collaboration.slice(-3)) {
      const topic = typeof m.topic === "string" ? m.topic : JSON.stringify(m).slice(0, 120);
      const consensus = typeof m.consensus === "string" ? "（共识：" + m.consensus + "）" : "";
      lines.push("- " + topic + consensus);
    }
  }
  if (memories.length) lines.push(formatMemories(memories));
  lines.push(STYLE_TEXT);
  lines.push("输出自查：正文 60–80 字、绝不超过 100 字，超了就删。");
  let prompt = lines.join("\n");
  if (prompt.length > MAX_PERSONAL_CHARS) {
    const cut = prompt.indexOf("协作记忆");
    const styleAt = prompt.indexOf("对话风格");
    if (cut > 0 && styleAt > cut) prompt = prompt.slice(0, cut).trimEnd() + "\n" + prompt.slice(styleAt);
  }
  return prompt;
}

function sourceOf(card: Card, sourceId: string): Source | undefined {
  return card.sources.find((s) => s.id === sourceId);
}
// 可引用条目：本人成果（非通用知识）、来源可展示、来源存在。
function citeable(card: Card, sourceId: string, attribution: string): boolean {
  if (attribution !== "academician" || sourceId === "general") return false;
  const s = sourceOf(card, sourceId);
  return !!s && s.displayable !== false;
}

export interface SelectedRef {
  id: string;
  kind: "kp" | "me" | "case";
  tag: string;
  text: string;
  sourceId: string;
  confidence: string;
  literature: boolean;
}

const MAX_KP = 12;
const MAX_ME = 3;
const MAX_CASE = 3;
const MAX_PROMPT_CHARS = 4000;
const MAX_CITATIONS = 2;

// 选择与压缩：优先文献蒸馏条目（tag 含「文献」），其余按原顺序。
export function selectRefs(memberId: string): {
  card: Card;
  prefix: string;
  kps: SelectedRef[];
  methods: SelectedRef[];
  cases: SelectedRef[];
} | null {
  const entry = MEMBER_KNOWLEDGE[memberId];
  if (!entry) return null;
  const { card, prefix } = entry;
  const lit = (tag: string) => tag.includes("文献");
  const kpsAll = card.knowledgePoints
    .map((k, i) => ({ k, i }))
    .filter(({ k }) => citeable(card, k.sourceId, k.attribution))
    .sort((a, b) => Number(lit(b.k.tag)) - Number(lit(a.k.tag)))
    .slice(0, MAX_KP)
    .map(({ k, i }) => ({
      id: `${prefix}-kp${i}`,
      kind: "kp" as const,
      tag: k.tag,
      text: k.text,
      sourceId: k.sourceId,
      confidence: k.confidence,
      literature: lit(k.tag),
    }));
  const methods = card.methodology
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.confidence === "documented" && citeable(card, m.sourceId, m.attribution))
    .slice(0, MAX_ME)
    .map(({ m, i }) => ({
      id: `${prefix}-me${i}`,
      kind: "me" as const,
      tag: "研究方法",
      text: m.text + "（讨论用法：" + m.howToUse + "）",
      sourceId: m.sourceId,
      confidence: m.confidence,
      literature: false,
    }));
  const caseStrategyKnown = (c: CaseItem) => !c.strategy.startsWith("公开资料未详载");
  const caseLit = (c: CaseItem) => ["z8", "n7", "n8"].includes(c.sourceId);
  const cases = card.cases
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.attribution === "academician" && caseStrategyKnown(c) && citeable(card, c.sourceId, c.attribution))
    .sort((a, b) => Number(caseLit(b.c)) - Number(caseLit(a.c)))
    .slice(0, MAX_CASE)
    .map(({ c, i }) => ({
      id: `${prefix}-case${i}`,
      kind: "case" as const,
      tag: "案例",
      text: c.name + "——问题：" + c.coreProblem + " 策略：" + c.strategy,
      sourceId: c.sourceId,
      confidence: c.confidence,
      literature: caseLit(c),
    }));
  return { card, prefix, kps: kpsAll, methods, cases };
}

export function buildKnowledgePrompt(
  memberId: string,
  library?: MemoryBrief[],
): string | null {
  // 学生 Agent：注入个人资料（P5）+ 协作记忆（P6）；院士 Agent：注入专业知识卡（P4）
  if (PERSONAL_BY_MEMBER[memberId]) return buildPersonalPrompt(memberId, library);
  const sel = selectRefs(memberId);
  if (!sel) return null;
  const { card, kps, methods, cases } = sel;
  const lines: string[] = [];
  lines.push(`【角色知识注入：${card.member.displayName}（${card.member.discipline}）】`);
  lines.push("身份：" + card.profile.summary);
  if (card.profile.researchDirections?.length)
    lines.push("研究方向：" + card.profile.researchDirections.join("；"));
  lines.push("专业知识与观点（条目末尾「来源：」为该条依据的真实来源名称，供引用时逐字复制）：");
  for (const k of kps) {
    const src = sourceOf(card, k.sourceId);
    lines.push(`[${k.id}]（${k.tag}｜来源：${src ? src.displayTitle : ""}）${k.text}`);
  }
  if (methods.length) {
    lines.push("研究方法：");
    for (const m of methods) {
      const src = sourceOf(card, m.sourceId);
      lines.push(`[${m.id}] ${m.text}（来源：${src ? src.displayTitle : ""}）`);
    }
  }
  if (cases.length) {
    lines.push("工程与科研案例：");
    for (const c of cases) {
      const src = sourceOf(card, c.sourceId);
      lines.push(`[${c.id}] ${c.text}（来源：${src ? src.displayTitle : ""}）`);
    }
  }
  if (card.applicationKnowledge?.length) {
    lines.push("跨场景借鉴方向（推演）：");
    for (const a of card.applicationKnowledge)
      lines.push("- " + a.scenario + "：" + a.analysisDirection);
  }
  lines.push(
    "输出自查（最后一步）：①正文 60–80 字、绝不超过 100 字，超了就删；②若正文使用了上文任何专业知识、观点、方法或案例，必须在回答末行输出【引用：来源1，来源2】，不可省略，来源名称逐字复制条目中的「来源：」文字；③同一观点既有期刊文献来源、又有访谈/报道来源时，只能引用期刊文献来源。",
  );
  lines.push(STYLE_TEXT);
  lines.push(
    "引用规则（硬性要求）：只要回答内容用到了上文列出的任何专业知识、研究成果、观点、方法或案例——包括以「在之前的研究中」「我们做过试验」「北京300余座桥」这类口吻引用自己的经历——就必须在回答正文后另起一行输出引用标记，格式为【引用：来源1，来源2】。来源名称必须逐字复制条目中「来源：」后的文字，例如条目写着（来源：某某期刊·某某研究（2020）），引用时就写【引用：某某期刊·某某研究（2020）】，名称一个字都不要改。最多 2 个来源，且必须对应不同来源；当同一观点既有期刊文献来源、又有访谈/报道来源时，优先引用期刊文献来源；只有与所列知识完全无关的纯常识发言才可省略引用行。禁止自行编造上文没有的来源名称、论文标题、作者、年份或链接。",
  );
  let prompt = lines.join("\n");
  // 超预算时按 场景借鉴 → 案例 → 方法 顺序裁剪，知识观点保留
  while (prompt.length > MAX_PROMPT_CHARS) {
    const cutScene = prompt.indexOf("跨场景借鉴方向");
    if (cutScene > 0) {
      prompt = prompt.slice(0, cutScene).trimEnd() + "\n" + prompt.slice(prompt.indexOf("引用规则"));
      continue;
    }
    break;
  }
  return prompt;
}

export interface Citation {
  id: string;
  kind: "kp" | "me" | "case";
  tag: string;
  sourceId: string;
  sourceType: string;
  displayTitle: string;
  url: string;
  confidence: string;
}

function refById(sel: NonNullable<ReturnType<typeof selectRefs>>, id: string): SelectedRef | undefined {
  return [...sel.kps, ...sel.methods, ...sel.cases].find((r) => r.id === id);
}

// 归一化：仅保留中英文与数字，供来源名称的宽松比对
function normSourceName(s: string): string {
  return s.replace(/[^\w\u4e00-\u9fa5A-Za-z]/g, "");
}

// P7：解析模型输出的【引用：来源1，来源2】标记（兼容内联 [编号]）→ 程序解析出真实来源。
// 来源名称必须能匹配注入时列出过的条目来源（逐字或包含关系）；
// 模型编造的来源名称/文献信息一律丢弃；按来源去重，最多两条不同来源。
export function extractCitations(
  text: string,
  memberId: string,
): { text: string; citations: Citation[] } {
  const sel = selectRefs(memberId);
  const marker = /【引用[:：]\s*([^\】]*)】/g;
  const inline = /\[([a-z]+-(?:kp|me|case)\d+)\]/g;
  const clean = text
    .replace(/【引用[:：][^\】]*】/g, "")
    .replace(inline, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!sel) return { text: clean, citations: [] };

  const all = [...sel.kps, ...sel.methods, ...sel.cases];
  // 来源名称（归一化）→ sourceId：仅收集注入清单内、可展示的来源
  const byName = new Map<string, string>();
  for (const ref of all) {
    const s = sourceOf(sel.card, ref.sourceId);
    if (!s || s.displayable === false) continue;
    byName.set(normSourceName(s.displayTitle), ref.sourceId);
  }
  const matchSource = (raw: string): string | undefined => {
    const n = normSourceName(raw);
    if (n.length < 4) return undefined;
    if (byName.has(n)) return byName.get(n);
    if (n.length >= 6) {
      for (const [name, sid] of byName) {
        if (name.includes(n) || n.includes(name)) return sid;
      }
    }
    return undefined;
  };

  const pairs: { ref: SelectedRef }[] = []; // 按模型给出的先后顺序记录
  let m: RegExpExecArray | null;
  while ((m = marker.exec(text))) {
    for (const raw of m[1].split(/[，,、\s]+/)) {
      if (!raw.trim()) continue;
      const sid = matchSource(raw);
      if (!sid || pairs.some((x) => x.ref.sourceId === sid)) continue;
      // 来源名匹配：该来源下优先取「文献」条目作为代表
      const refs = all.filter((r) => r.sourceId === sid);
      refs.sort((a, b) => Number(b.literature) - Number(a.literature));
      pairs.push({ ref: refs[0] });
    }
  }
  while ((m = inline.exec(text))) {
    const ref = refById(sel, m[1]);
    if (ref && !pairs.some((x) => x.ref.sourceId === ref.sourceId)) pairs.push({ ref });
  }
  // 期刊文献来源跨来源优先排序，再按来源去重、最多两条
  pairs.sort((a, b) => Number(b.ref.literature) - Number(a.ref.literature));
  const citations: Citation[] = [];
  const usedSources = new Set<string>();
  for (const { ref } of pairs) {
    if (usedSources.has(ref.sourceId)) continue;
    const s = sourceOf(sel.card, ref.sourceId);
    citations.push({
      id: ref.id,
      kind: ref.kind,
      tag: ref.tag,
      sourceId: ref.sourceId,
      sourceType: s?.sourceType ?? "",
      displayTitle: s?.displayTitle ?? "",
      url: s?.url ?? "",
      confidence: ref.confidence,
    });
    usedSources.add(ref.sourceId);
    if (citations.length >= MAX_CITATIONS) break;
  }
  return { text: clean, citations };
}
