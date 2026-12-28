export type Cue = { id:string; human:boolean; text:string; act:string; label:string; pattern?:RegExp };
const hints:Record<number, RegExp> = {
  1:/功能|需求|活动|空间组织|做什么|用途|分区/,
  2:/[六6]个?[人名位]|半年|半个年|[六6]个?月|驻留|采样/,
  4:/庄老|庄院|社交|交流|公共空间|共享空间|隔绝|尺度|多大|面积|大小|公共舱|六个人|6个人/,
  7:/运输|运载|火箭|构件|穹[顶鼎]|[琼穷]顶|网格|网架|开敞|开阔|支柱|覆盖|拱顶|圆顶|大跨度/,
  9:/心理|心里|封闭|合拢|穹顶|压抑|半年|外面|外部|窗外|景色|视野|看出去|看到|看见|孤独/,
  14:/玻璃|变色|透光|分区|模拟|仿真|模型|调光|比较|推演|分开|同时|区域|对比/
};
export function parseScript(raw:string) {
  let act="";
  const cues:Cue[]=[];
  for(const line of raw.split(/\r?\n/)){
    if(line.startsWith("## 第")) act=line.slice(3);
    const m=line.match(/^\*\*(.+?)\*\*\s+(.+)$/);
    if(!act || !m) continue;
    const [,label,text]=m;
    const id=label.startsWith("Pluto")?"lin":label.startsWith("A ")?"chen":label.startsWith("庄")?"li":"zhou";
    const pattern=hints[cues.length+1];
    if(!!pattern!==label.includes("本人")) throw Error("请检查剧本发言顺序："+label);
    cues.push({id,label,text,human:!!pattern,pattern,act});
  }
  if(cues.length!==14) throw Error("需要同步更新剧本节点");
  return cues;
}
export function matches(c:Cue,id:string,text:string) {
  return c.human && c.id===id && !!c.pattern?.test(text.replace(/[\s，。！？、,.]/g,""));
}

// 只有导师主动接话。学生本人和个人 Agent 都必须等待操作。
export function automaticCue(cue:Cue|undefined):boolean {
  return !!cue && !cue.human && (cue.id==="zhou" || cue.id==="li");
}
