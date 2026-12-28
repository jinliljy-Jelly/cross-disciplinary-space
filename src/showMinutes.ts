import type { Message, Summary } from "./contracts";
export function minutes(messages: Message[]): Summary {
  const positions: string[] = [];
  const shown = new Set(messages.map((m) => m.scriptCue));
  const add = (k: number, summary: string) => {
    if (shown.has(k)) positions.push(summary);
  };
  const setup = messages
    .slice()
    .reverse()
    .find((m) => m.scriptCue === 2);
  if (setup) positions.push("任务设定 · " + setup.text);
  add(3, "空间共享 · 实验独立设置，科研讨论和生活交流共用公共舱。");
  add(5, "极地经验 · 长城站的共享空间支持运动和聚会。");
  add(8, "结构原理 · 气膜体育馆利用内外压差使膜面张紧。");
  add(10, "适用边界 · 火星舱体需验证长期承压及边界连接。");
  add(11, "心理需求 · 长期驻留者能否保持对外部环境的感知？");
  add(14, "调光原理 · 电致变色可调节透光量，材料仍需适应折叠。");
  add(15, "使用冲突 · 同一时刻，科研和休息可能需要不同的光环境。");
  if (!positions.length)
    positions.push(
      ...messages.slice(-3).map((m) => m.author.name + "：" + m.text),
    );
  const last = messages.at(-1);
  if (last && !last.scriptCue && setup)
    positions.push("补充发言 · " + last.text);
  const disagreements = messages
    .filter((m) => /我不同意|我反对|不赞同/.test(m.text))
    .map((m) => m.author.name + "：" + m.text);
  const action = [...messages].reverse().find((m) => m.scriptCue === 16);
  const next = action
    ? action.author.name + "：" + action.text
    : shown.has(15)
      ? "评估不同活动区域能否独立调光。"
      : shown.has(14)
        ? "检查调光与折叠运输能否兼容。"
        : shown.has(11)
          ? "分析公共舱内的视野需求。"
          : shown.has(10)
            ? "验证舱体长期承压的可行性。"
            : shown.has(5)
              ? "结合驻留人数讨论公共空间尺度。"
              : "梳理生活和科研需求。";
  return { positions, consensus: "尚未达成共识", disagreements, next };
}
