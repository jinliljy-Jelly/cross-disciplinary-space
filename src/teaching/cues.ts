export type Cue = {
  id: string;
  role: "human" | "personal" | "mentor";
  text: string;
  act: string;
  label: string;
  pattern?: RegExp;
};
const hints: Record<number, RegExp> = {
  1: /功能|需求|活动|空间组织|做什么|用途|分区/,
  2: /[六6]个?[人名位]|半年|半个年|[六6]个?月|驻留|采样/,
  4: /南极|极地|考察站|科考|庄老|庄院|社交|交流空间|隔绝|大型|大尺度/,
  7: /[膜模磨摸]结[构够]|[膜模]材|折叠|收起|展开|充气|帐篷/,
  11: /心理|心里|封闭|合拢|钢架|穹顶|压抑|半年|外面|外部|窗外|景色|视野|看出去|看到|看见|孤独/,
  16: /分区|模拟|仿真|模型|调光|比较|推演|分开|同时|区域|对比/,
};
export function parseScript(raw: string) {
  let act = "";
  const cues: Cue[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("## 第")) act = line.slice(3);
    const m = line.match(/^\*\*(.+?)\*\*\s+(.+)$/);
    if (!act || !m) continue;
    const [, label, text] = m;
    const id = label.startsWith("Pluto")
      ? "lin"
      : label.startsWith("A ")
        ? "chen"
        : label.startsWith("庄")
          ? "li"
          : "zhou";
    const pattern = hints[cues.length + 1];
    const role = label.includes("本人") ? "human"
      : label.includes("个人 Agent") ? "personal" : "mentor";
    if (!!pattern !== (role === "human") || (role === "mentor") !== label.includes("导师"))
      throw Error("请检查剧本发言顺序：" + label);
    cues.push({ id, label, text, role, pattern, act });
  }
  if (cues.length !== 16) throw Error("需要同步更新剧本节点");
  return cues;
}
export function matches(c: Cue, id: string, text: string) {
  return (
    c.role === "human" &&
    c.id === id &&
    !!c.pattern?.test(text.replace(/[\s，。！？、,.]/g, ""))
  );
}
export function sceneAt(n: number): 0 | 1 | 2 {
  return n >= 14 ? 2 : n >= 10 ? 1 : 0;
}
