import type {Message,Summary} from "./contracts";
export function minutes(messages:Message[]):Summary {
  const positions:string[]=[];
  const shown=new Set(messages.map(m=>m.scriptCue));
  const add=(k:number,summary:string)=>{
    if(shown.has(k))positions.push(summary);
  };
  const setup=messages.find(m=>m.scriptCue===2);
  if(setup)positions.push("任务设定 · "+setup.text);
  add(3,"功能组织 · 科研讨论、运动和日常交流共用公共舱。");
  add(5,"庄老师以南极长城站为例，说明社交空间的价值，并建议根据讨论、运动等活动确定公共舱尺度。");
  add(6,"活动布局 · 中央开敞，边缘供小组交流与休息。");
  add(8,"结构选择 · 网格穹顶拆分为杆件与节点，分批运输、现场组装，减少中央支柱，保持场地灵活。");
  add(10,"围护比选 · 半透明膜提供漫射光，透明玻璃保留外部视野。");
  add(9,"心理需求 · 长期驻留时保留山景和日常光影变化。");
  add(11,"技术迁移 · 将航空舷窗的电致变色技术用于穹顶。");
  add(12,"动态建筑表皮 · 模拟生活与科研两种光环境。");
  add(13,"观察结果 · 整体调光会使背光一侧也变暗。");
  if(!positions.length)positions.push(...messages.slice(-3).map(m=>m.author.name+"："+m.text));
  const last=messages.at(-1);
  if(last && !last.scriptCue && setup)positions.push("补充发言 · "+last.text);
  const disagreements=messages.filter(m=>/我不同意|我反对|不赞同/.test(m.text)).map(m=>m.author.name+"："+m.text);
  const agreed=messages.filter(m=>/一致同意|大家同意|达成共识/.test(m.text)&&!/[？?]|尚未|没有|未能|没有达成/.test(m.text));
  const action=[...messages].reverse().find(m=>m.scriptCue===14);
  if(action)positions.push("方案选择与分工 · "+action.author.name+"："+action.text);
  const next=action? (/分区|模拟|推演|模型/.test(action.text)?"Pluto 提供空间布局，A 同学建立光照数字模型，共同对比整体与分区调光。":action.text) :
    shown.has(13)?"评估按日照方向分区调光的效果。":
    shown.has(12)?"观察调暗后山脊是否清晰。":
    shown.has(10)?"兼顾外部视野和强光下的舒适度。":
    shown.has(9)?"结合视野需求比较围护材料。":
    shown.has(8)?"讨论网格间的围护选材。":
    shown.has(5)?"讨论共享空间的布局。":"梳理生活和科研需求。";
  return {positions,consensus:agreed.at(-1)?.text??"尚未达成明确共识",disagreements,next};
}
