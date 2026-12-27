import { messageSource, type Member, type Message } from "./contracts";
import type { DispatchResult, ReplyResult } from "./ai";

export const RESPONDERS = 2;

const EXPERT_IDS = ["zhou", "li"];
const isExpert = (m: Member) => EXPERT_IDS.includes(m.id);
const isExpertId = (id: string) => EXPERT_IDS.includes(id);

/** 成员可能被叫到的称呼。语音转写常丢掉空格（"A 同学" → "A同学"）。 */
export function aliases(m: Member): string[] {
  const set = new Set<string>();
  const add = (s: string) => {
    const t = s.trim();
    if (t) set.add(t);
  };
  add(m.name);
  const tight = m.name.replace(/\s+/g, "");
  if (tight !== m.name) add(tight);
  if (m.id === "zhou") { add("聂老师"); add("聂院士"); }
  if (m.id === "li") { add("庄老师"); add("庄院士"); }
  if (!isExpert(m)) {
    // 学生 Agent："A 同学" 可被简称成 "A"
    const short = tight.replace(/同学$/, "");
    if (short !== tight) add(short);
  }
  return [...set];
}

// 称呼之后紧跟这些词，说明是在请对方说话
const AFTER =
  /^(你|您|也|先|再|来|帮|给|能|可以|说说|说下|说一下|讲讲|讲下|讲讲|谈谈|看看|看下|聊聊|回答|答一下|补充|怎么|觉得|认为|提个|出个|发表|评价|分析|意见|看法|想法|观点)/;

/**
 * 正则点名：返回被点到的成员 id，按出现顺序。
 *
 * 只认「请求意 + 称呼」或「称呼 + 说话动词」，明确排除回溯性叙述：
 *   请 A 同学说说          → 点名
 *   A 同学你怎么看          → 点名
 *   庄老师给点意见          → 点名
 *   A 同学提出过需求        → 不算（回溯叙述）
 *   刚才庄老师提到成本      → 不算（引用他人观点）
 */
export function mentionByRule(text: string, members: Member[]): string[] {
  if (!text) return [];
  const hits: { id: string; at: number }[] = [];
  const sentences = text.split(/[。！？!?；;\n]/).filter((s) => s.trim());
  for (const sentence of sentences) {
    for (const m of members) {
      if (hits.some((h) => h.id === m.id)) continue;
      for (const name of aliases(m)) {
        const at = sentence.indexOf(name);
        if (at < 0) continue;
        const after = sentence.slice(at + name.length, at + name.length + 10).replace(/^[，,、\s]+/, "");
        const before = sentence.slice(Math.max(0, at - 3), at);
        const requested = /(请|让|叫|问|找|麻烦)/.test(before);
        const speaking = AFTER.test(after);
        // 「请A同学」后面即便没有动词也是明确点名
        const addressed = requested && /(同学|老师|院士|先生|教授)/.test(name) && !/^(提出|提到|说过|讲过|之前|刚才)/.test(after);
        if (!speaking && !addressed) continue;
        hits.push({ id: m.id, at });
        break;
      }
    }
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.id);
}

export interface DecideInput {
  /** 触发本轮的那条发言 */
  text: string;
  /** 在场 AI 成员 */
  candidates: Member[];
  /** 最近一位发言者，避免同一人连说 */
  lastSpeaker?: string;
  /** 本轮已经说过的成员 */
  spoken?: string[];
}

export interface Decide extends DispatchResult {
  via: "rule" | "model" | "none";
}

export interface PlanInput extends DecideInput {
  topic?: string;
  recent: ReturnType<typeof recentForDispatch>;
}

export function pickSpeakers(candidates: Member[], ids: string[], lastSpeaker?: string) {
  return [...new Set(ids)].filter(id => id !== lastSpeaker && candidates.some(m => m.id === id)).slice(0, RESPONDERS);
}

export function fallbackSpeakers(i: DecideInput) {
  const available = i.candidates.filter(m => m.id !== i.lastSpeaker && !i.spoken?.includes(m.id));
  const first = available.find(isExpert) ?? available[0];
  return first ? [first.id] : [];
}

export async function planTurn(i: PlanInput, ask: (payload: unknown) => Promise<DispatchResult>): Promise<Decide> {
  const available = i.candidates.filter(m => !i.spoken?.includes(m.id) && m.id !== i.lastSpeaker);
  const named = mentionByRule(i.text, available);
  const pause = /^(?:大家|我们|请|先|都|就|暂时|一下|让我们)*(?:别说话|暂停(?:讨论)?|等我一下|停一下|不用回(?:答|复)?|到这里|结束讨论|我先想想|让我想想)[。！! ]*$/.test(i.text.trim());
  if (!available.length || pause)
    return { speakers: [], mentioned: [], converged: false, via: "rule" };
  const previous = [...i.recent].reverse().find(m => m.source === "ai");
  const other = available.filter(m => m.id !== previous?.authorId);
  const fallback = fallbackSpeakers({ ...i, candidates: other.length ? other : available });
  try {
    const model = await ask({
      topic: i.topic, text: i.text, candidates: toCandidates(available),
      messages: i.recent, lastSpeaker: i.lastSpeaker,
    });
    const mentioned = named.length ? named : pickSpeakers(available, model.mentioned);
    const speakers = pickSpeakers(available, named.length ? named : [...mentioned, ...model.speakers]);
    // 代笔是学生主动发起的新一轮。仅在明确收尾或暂停时允许空计划。
    const closing = /^(?:好(?:的)?|嗯+|谢谢(?:大家)?|收到|明白了|知道了)[。！! ]*$/.test(i.text.trim());
    if (!speakers.length && !closing && !model.converged && !i.spoken?.length)
      return { speakers: fallback, mentioned: [], converged: false, via: "none" };
    return { ...model, speakers, mentioned, via: "model", converged: model.converged === true };
  } catch {
    return { speakers: named.length ? named.slice(0, RESPONDERS) : i.spoken?.length ? [] : fallback,
      mentioned: named, converged: false, via: named.length ? "rule" : "none" };
  }
}

export function needsHuman(result: ReplyResult, mode?: string) {
  return mode === "inquiry" || result.waitForHuman === true || /[？?][”’」』）)]*\s*$/.test(result.text);
}

/** 提前生成，但只在上一条气泡完整播放后交付。错误也要等气泡读完。 */
export async function prepareDuringSpeech<T>(
  display: Promise<void>, generate: () => Promise<T>, onWaiting: () => void,
) {
  let ready = false;
  const pending = generate().then(
    value => ({ok:true as const, value}),
    error => ({ok:false as const, error}),
  ).finally(() => { ready = true; });
  await display;
  if (!ready) onWaiting();
  const result = await pending;
  if (!result.ok) throw result.error;
  return result.value;
}

/** 发言记录里的来源标记；真人亲手发声不加修饰 */
export function sourceLabel(derived: "human" | "agent" | "ai"): string {
  return derived === "agent" ? "AI 代笔" : "";
}

/** 由成员列表整理出调度候选（P8 修订：区分专家 / 学生） */
export function toCandidates(members: Member[], spoken: string[] = []) {
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    discipline: m.discipline,
    role: (isExpertId(m.id) ? "expert" : "student") as "expert" | "student",
    spoken: spoken.includes(m.id),
  }));
}

/** 把对话历史压成调度所需的最近若干条，避免请求体随讨论无限增长 */
export function recentForDispatch(
  messages: Message[],
  limit = 12,
) {
  return messages
    .filter((m) => m.kind === "statement" && m.text.trim())
    .slice(-limit)
    .map((m) => ({
      authorId: m.author.id,
      authorName: m.author.name,
      text: m.text.slice(0, 400),
      source: messageSource(m),
      mode: m.mode,
      stage: m.stage,
    }));
}
