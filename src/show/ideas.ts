import { card, type Inspiration, type Material } from "../brainstorm/content";
import type { Project } from "../contracts";
// 资料与实际发言关联，未提交的草稿不出现在空间里。
export const frames: (Material & { at: number; feature?: boolean })[] = [
  {at:3,...card("schedule"),title:"航天器的空间复用",kind:"航空航天工程",body:"将任务时序和舱内空间对应起来。科研讨论、个人工作和集体活动若能错时开展，就可以共用同一区域。",insight:"从科研切换到休息，哪些设备需要收纳？"},
  {at:3,...card("plan"),title:"复合型公共舱",kind:"创意构想",art:"overlap",body:"生活、科研和交流对空间的要求存在交集。保留独立的样本操作区，把数据研讨和日常交流安排在共享区域。",insight:"哪些活动可以同时发生，哪些需要错开？"},
  {at:5,feature:true,...card("station"),title:"南极长城站中的公共空间",kind:"项目与研究"},
  {at:6,feature:true,...card("lounge"),art:"activityPlan",title:"中央开敞，边缘交流",kind:"建筑学",body:"中央区域保留完整的活动范围，边缘提供相对安静的交流空间。",insight:"集体活动进行时，如何保留安静的交流区域？"},
  {at:7,...card("structure"),id:"card/fairing",art:"fairing",title:"运载火箭的尺寸约束",kind:"航空航天工程",body:"构件连同包装、固定装置都需要装入整流罩的可用空间。运输前需要核对最长构件和最宽截面。",insight:"怎样划分杆件长度，才能兼顾运输与现场装配？"},
  {at:8,...card("dome"),title:"大跨度网格穹顶",kind:"结构工程",body:"杆件通过节点连接成空间网格，将荷载传递到周边支承。构件的分段还要考虑运输、连接和现场安装顺序。",insight:"支承位置如何影响中央活动区？"},
  {at:10,...card("material"),title:"透光与透视",kind:"结构工程",body:"光线能穿过材料，并不意味着能看清外部景物。半透明漫射膜会散射光线，透明玻璃更容易保留清晰的轮廓。"},
  {
    at: 11, feature: true, ...card("window"),
    title: "像调舷窗一样调节穹顶",
    body: "看这三扇明暗不同的飞机舷窗。如果穹顶也能这样调节，讨论数据时就把它调暗一些，休息看山时再调亮。",
    insight: "从看山切换到看屏幕时，调到哪一档就能读清图表？",
  },
  {at:12,...card("light"),title:"动态建筑表皮",kind:"跨学科知识迁移",body:"把调光单元布置在穹顶网格中，按日照方向、视野和活动需求改变透光率。",insight:"统一调暗会怎样影响背光区域？"}
];

export function materials(p: Project, step: number): Inspiration[] {
  return frames.filter(f=>f.at<=step).reverse().flatMap(({at,feature,...item})=>{
    const m=p.messages.find(m=>m.scriptCue===at);
    if(!m)return [];
    const role=m.source==="agent" && ["lin","chen"].includes(m.author.id)?" 个人 Agent":"";
    return [{...item,memberId:m.author.id,author:m.author.name+role,demo:false,quote:m.text}];
  });
}
