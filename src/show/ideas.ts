import { card, type Inspiration, type Material } from "../brainstorm/content";
import type { Project } from "../contracts";
import { cues } from "../showData";

// 按台词预置拍摄素材。复用公共资料库的照片和出处，文案改动只在剧本中生效。
export const frames: (Material & { at: number; feature?: boolean })[] = [
  {
    at: 3, ...card("schedule"),
    body: "把六名队员的一天排成六行，标出做实验、讨论数据和日常交流的时段。沿着同一列往下看，圈出同时用到公共舱的队员。",
    insight: "哪几个时段需要给六个人都留出位置？",
  },
  {
    at: 3, id: "card/sharedTable", art: "people",
    title: "实验分开做，数据围桌谈", kind: "空间推演",
    body: "可以给地质实验留一间独立的舱室。分析结果时，队员把图表带到公共舱，讨论结束后，大家还能围着同一张桌子聊天。",
    insight: "从讨论数据切换到日常交流，桌上哪些东西需要收起来？",
  },
  {
    at: 4, id: "card/polarStation", art: "station",
    title: "南极科考站为何留出这么大的空间？", kind: "案例提问",
    body: "在科考站里，几个人围坐聊天只占房间的一角。把社交空间画得更大，队员们还能一起做什么？",
    insight: "如果把这里缩小到只放得下一张桌子，会少掉哪些活动？",
  },
  {
    at: 5, feature: true, ...card("station"),
    insight: "把长城站的大厅换成六个人的火星公共舱，哪些活动需要更高的天花板，哪些只需要更宽的地面？",
  },
  {
    at: 6, id: "card/activity", art: "activity",
    title: "中央留给运动，边上留给交谈", kind: "空间草图",
    body: "六个人一起运动时，把公共舱中央的地面腾出来。两三个人想聊几句，可以坐在边上，给其他人留出活动的余地。",
    insight: "能让六个人一起运动的公共舱，怎么装进运输飞船？",
  },
  {
    at: 7, id: "card/folding", art: "folding",
    title: "把膜折起来，运到火星再展开", kind: "运输设想",
    body: "试着把公共舱的外膜像手风琴一样折起，缩小运输时占用的空间。抵达火星后，再沿折痕把膜铺开。",
    insight: "膜铺开以后，靠什么把它撑到能让六个人在下面活动的高度？",
  },
  {
    at: 8, id: "card/airHall", art: "airHall",
    title: "气膜怎样撑起无柱球场？", kind: "原理示意",
    body: "在地球上的气膜体育馆里，馆内气压比室外略高。压差把柔软的膜面向外撑紧，场地中央就能留出一整片无柱空间。",
    insight: "从体育馆借来这个办法时，得先比较地球和火星的哪一项环境条件？",
  },
  {
    at: 9, id: "card/pressure", art: "pressure",
    title: "换到火星，膜两侧的压差会更大吗？", kind: "原理追问",
    body: "在地球上，馆内外的气压很接近。到了火星，舱外空气稀薄，舱内却要供人呼吸。图中长短不同的箭头表示膜两侧的气压作用。",
    insight: "能撑起体育馆的膜，能长期承受火星舱内外的压差吗？",
  },
  {
    at: 11, id: "card/cabinView", art: "cabinView", kind: "视线草图",
    title: "住上半年，从哪里看得见舱外？",
    body: "在刚搭起的钢架下，选一个队员每天都会坐的位置。沿着视线看出去，画出杆件之间能看到的那片火星地貌。",
    insight: "工作结束后，你最想从公共舱的哪个位置向外看？为什么？",
  },
  {
    at: 12, feature: true, ...card("ridge"),
    body: "这是火星盖尔陨石坑内的夏普山。想象休息时，抬头就能看见这条山脊。回到同一张桌子讨论数据时，眼前又多了一块屏幕。",
    insight: "同一个座位上，看清远山和读清屏幕上的图表，对光线的要求有什么不同？",
  },
  {
    at: 13, ...card("window"),
    title: "像调舷窗一样调节穹顶",
    body: "看这三扇明暗不同的飞机舷窗。如果穹顶也能这样调节，讨论数据时就把它调暗一些，休息看山时再调亮。",
    insight: "从看山切换到看屏幕时，调到哪一档就能读清图表？",
  },
  {
    at: 15, id: "card/taskLighting", art: "taskLighting",
    title: "能否只调暗科研区上方？", kind: "待验证设想",
    body: "刚才整片穹顶一起变暗了。试着只把看数据的队员头顶那一片调暗，让旁边休息的人还能透过明亮的一侧看山。",
    insight: "两人同时使用公共舱时，和整体调光相比，分区调光能否让一人看清图表，另一人看清山脊？",
  },
];

export function materials(p: Project, step: number): Inspiration[] {
  const recent = p.messages.slice().reverse();
  return frames
    .filter((frame) => frame.at <= step)
    .reverse()
    .flatMap(({ at, feature, ...item }) => {
      const cue = cues[at - 1];
      const message = recent.find((m) => m.scriptCue === at);
      const member = message?.author ?? p.slots.find((m) => m?.id === cue.id);
      if (!member) return [];
      const role = cue.role === "personal" ? " 个人 Agent"
        : cue.role === "human" && message?.source === "agent" ? "（代读）" : "";
      // 定位跳过的句子只恢复示意图，不补写发言原文。
      return [{ ...item, memberId: member.id, author: member.name + role,
        demo: !message, quote: message?.text }];
    });
}
