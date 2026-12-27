import { DEMO_ONLY } from "./config";
import type { Citation, Member, Message, Summary } from "./contracts";
export type Mode = "offline" | "live";
/** 个人 Agent 最近协作记忆的精简形态（随请求携带，仅作服务端参考材料） */
export interface MemoryBrief {
  topic?: string;
  consensus?: string;
  next?: string;
  positions?: string[];
}
export interface ReplyInput {
  member: Member;
  topic: string;
  text: string;
  messages: Message[];
  explain: boolean;
  discipline: string;
  /** P6：该成员最近 ≤3 条协作记忆（仅个人 Agent 携带） */
  library?: MemoryBrief[];
  participants?: { id: string; name: string }[];
  context?: { trigger?: string; reference?: string; targetId?: string };
}
export function offlineReply(i: ReplyInput, marsDome = false): string {
  if (marsDome) {
    if (i.explain)
      return "网壳是由杆件连成的曲面结构。想象把三角形拼成半球，交点是节点，杆件之间的空隙可以安装透光面板。";
    if (i.member.id === "chen")
      return "我想先做两种疏密不同的三角网格模型，比较杆件用量和节点受力，再看哪些位置能留出更大的采光面。";
    if (i.member.id === "lin")
      return "我建议在实验台上方用调光玻璃，把观察区留在视野开阔的一侧。我们可以切换玻璃状态，看看哪里容易出现眩光。";
    if (i.member.id === "zhou")
      return "（离线示例）先画出网壳到基础的传力路径，再检查开口周边和底部环梁的连接。比较网格方案时要保持跨度和荷载条件一致。";
    return "（离线示例）把科研、观察和休息区标在平面图上，沿着研究人员的日常路线检查采光、遮挡和通行空间。";
  }
  if (i.explain)
    return i.discipline === "建筑学"
      ? "可以把舵机理解为能准确控制开启角度的电动百叶。小狗耳朵由舵机驱动，小幅转动后回正。自由度就是可以独立运动的方向数量。"
      : "舵机是能控制转动角度的电机，用它带动耳朵，就能让小狗回应摸头。自由度表示可以独立运动的方向。";
  const ref =
    i.context?.reference ||
    i.messages.find((m) => m.id === i.messages.at(-1)?.reference)?.text;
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
export function localSummary(messages: Message[], marsDome = false): Summary {
  return {
    positions: messages
      .filter((m) => m.kind === "statement")
      .slice(-5)
      .map((m) => m.author.name + "：" + m.text),
    consensus: "尚未达成共识",
    next: marsDome
      ? "对比不同网格的受力表现，检查实验台采光和眩光"
      : "比较耳朵摆动方案，验证机械安全与用户感受",
  };
}
export async function requestAI(
  task: string,
  input: unknown,
  signal?: AbortSignal,
) {
  if (DEMO_ONLY) throw Error("离线演示不提供在线 AI 服务");
  const r = await fetch("/api/v1/ai/" + task, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(45000)])
      : AbortSignal.timeout(45000),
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
  text: string;
  /** P7：院士侧由服务端从知识编号解析出的真实来源（≤2 条） */
  citations?: Citation[];
  targetId?: string;
}
export async function reply(
  mode: Mode,
  i: ReplyInput,
  signal?: AbortSignal,
  marsDome = false,
): Promise<ReplyResult> {
  if (DEMO_ONLY || mode === "offline") return { text: offlineReply(i, marsDome) };
  const d = await requestAI(i.explain ? "explain" : "reply", i, signal);
  return {
    text: d.text,
    targetId: d.targetId,
    citations: Array.isArray(d.citations) ? d.citations : undefined,
  };
}
