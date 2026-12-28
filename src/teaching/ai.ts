import { DEMO_ONLY } from "../config";
import type { Citation, Member, Message, Summary } from "./contracts";
export type Mode = "offline" | "live";
/** 个人 Agent 最近协作记忆的精简形态（随请求携带，仅作服务端参考材料） */
export interface MemoryBrief {
  topic?: string;
  consensus?: string;
  next?: string;
  positions?: string[];
}
export interface Move {
  mode: string;
  focus: string;
  need?: "explore" | "understand" | "extend" | "evaluate" | "test";
  idea?: string;
}
export interface ReplyInput {
  move?: Move;
  stage?: string;
  support?: boolean;
  member: Member;
  topic: string;
  text: string;
  messages: Message[];
  explain: boolean;
  discipline: string;
  /** P6：该成员最近 ≤3 条协作记忆（仅个人 Agent 携带） */
  library?: MemoryBrief[];
}
export function offlineReply(i: ReplyInput): string {
  if (i.explain)
    return i.discipline === "建筑学"
      ? "可以把舵机理解为能准确控制开启角度的电动百叶。小狗耳朵由舵机驱动，小幅转动后回正。自由度就是可以独立运动的方向数量。"
      : "舵机是能控制转动角度的电机，用它带动耳朵，就能让小狗回应摸头。自由度表示可以独立运动的方向。";
  const ref = i.messages.find(
    (m) => m.id === i.messages.at(-1)?.reference,
  )?.text;
  if (i.member.id === "chen")
    return (
      "建议用舵机带动耳朵，摸头后延迟约半秒再小幅摆动。先验证角度、噪声和夹手风险。" +
      (i.text.includes("部件") ? "需要舵机、连接件、触摸传感器和控制板。" : "")
    );
  if (i.member.id === "lin")
    return (
      (ref ? "结合引用的方案，" : "") +
      "耳朵可以先向触摸方向轻转，再放松回正。避免连续大幅摇摆，用用户测试判断回应是否自然。"
    );
  if (i.member.id === "zhou")
    return "（离线示例，非真实模型生成）结构方案先看传力路径和连接节点：不同材料各干擅长的事，节点可靠才能形成整体；方案要施工可行，关键受力要留验证和疲劳校核的余地。";
  if (i.member.id === "li")
    return "（离线示例，非真实模型生成）先定功能需求和使用底线，再做空间组织；讨论舱的宜居性与使用体验要和使用效率一起评，建成后还应留使用后评估的数据口子。";
  return "先做一次轻触、耳朵转动、回正的完整反馈，再看大家能否理解。把机械安全和表达亲近感分开验证，暂时保留不同方案。";
}
export function localSummary(messages: Message[]): Summary {
  return {
    positions: messages
      .filter((m) => m.kind === "statement")
      .slice(-5)
      .map((m) => m.author.name + "：" + m.text),
    consensus: "尚未达成共识",
    next: "比较耳朵摆动方案，验证机械安全与用户感受",
  };
}
export async function requestAI(task: string, input: unknown, signal?: AbortSignal) {
  if (DEMO_ONLY) throw Error("离线演示不提供在线 AI 服务");
  const r = await fetch("/api/v1/teaching/" + task, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
  });
  const d = await r.json().catch(() => null);
  if (!d || typeof d !== "object" || Array.isArray(d))
    throw Error(
      `AI 后端响应异常（HTTP ${r.status}），请检查服务是否已启动、端口是否被占用`,
    );
  if (!r.ok) throw Error(d.error || "AI 服务暂不可用");
  return d;
}
export interface ReplyResult {
  waitForHuman?: boolean;
  continueDiscussion?: boolean;
  text: string;
  /** P7：院士侧由服务端从知识编号解析出的真实来源（≤2 条） */
  citations?: Citation[];
}
export async function reply(mode: Mode, i: ReplyInput, signal?: AbortSignal): Promise<ReplyResult> {
  if (DEMO_ONLY || mode === "offline") return { text: offlineReply(i) };
  const d = await requestAI(i.explain ? "explain" : "reply", i, signal);
  return {
    text: d.text,
    waitForHuman: d.waitForHuman === true,
    continueDiscussion: d.continueDiscussion === true,
    citations: Array.isArray(d.citations) ? d.citations : undefined,
  };
}

/** 调度结果（P8）：谁被点名、可选接话者、是否已达成共识 */
export interface DispatchResult {
  moves?: Record<string, Move>;
  stage?: string;
  waitForHuman?: boolean;
  mentioned: string[];
  speakers: string[];
  converged: boolean;
}
/** 请求服务端调度。失败时抛错，调用方退回规则快路径。 */
export async function dispatchTurn(
  input: unknown,
  signal?: AbortSignal,
): Promise<DispatchResult> {
  const d = await requestAI("dispatch", input, signal);
  return {
    moves: d.moves,
    stage: d.stage,
    waitForHuman: d.waitForHuman === true,
    mentioned: Array.isArray(d.mentioned) ? d.mentioned : [],
    speakers: Array.isArray(d.speakers) ? d.speakers : [],
    converged: d.converged === true,
  };
}
