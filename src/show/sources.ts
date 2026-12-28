import {frames} from "./ideas";
import {card,type Material} from "../brainstorm/content";
import aero from "../../references/personal-agents/chen-aero.json";

const project=aero.levels.l3_projects.projects[1];
function frame(at:number){return frames.find(f=>f.at===at)!}
function entry(base:Material,title:string,body:string,insight:string,kind="专业知识"):Material{
  return {...base,title,body,insight,kind};
}
export const sources:Record<number,Material[]>={
  3:[entry(frame(3),"航天器总体设计","总体设计需要协调任务、人员、空间和设备。将一昼夜的任务依次排开，标出需要独占空间的时间段，再检查同时进行的活动是否互相干扰。","先确定样本操作的独立范围，再核算公共舱可复用的面积。"),
    {...frame(3),title:"舱内空间复用",kind:"专业知识",art:"plan"}],
  5:[{...frame(5),kind:"项目与研究"}],
  6:[entry(frame(6),"公共空间设计项目","课堂项目（演示设定） · 以六人公共舱为对象，比较集体研讨、小组交谈与独处时的空间需求。Pluto 负责分析人群分布和通行路线。","在同一空间模型中叠加三种活动，检查穿行动线是否打断安静区域。","项目与研究")],
  8:[{...frame(8),title:"空间网格结构",kind:"专业知识"},
    entry(card("structure"),"装配式建造","将结构拆分成可制造、可运输的构件，在现场按顺序连接。需要同时核对包装尺寸、接头数量和安装时的临时稳定性。","比较两种杆件分段方式，分别统计最长构件和需要在现场完成的连接数量。")],
  10:[entry(card("material"),"建筑膜材料","建筑膜材可通过张拉保持形状。采光效果随材料、涂层和表面处理变化。透明膜和漫射膜的视觉效果不同。","这里比较的是视觉表现。承压、气密和辐射防护还需要独立验证。"),
    {...frame(10),kind:"专业知识"}],
  11:[entry(card("window"),project.name,"课程设计（演示设定） · "+project.intro+project.content+project.myRole,project.transferable,"项目与研究"),
    entry(card("light"),"电致变色技术","电压改变材料的着色状态，从而调节可见光透过率。与机械遮挡相比，调暗后仍能保留部分外部视野。","将舷窗的单块调光扩展到穹顶时，需要比较不同网格朝向和控制范围。")],
  12:[{...frame(12),kind:"专业知识"}]
};
