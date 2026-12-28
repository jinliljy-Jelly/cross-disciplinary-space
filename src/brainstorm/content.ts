import type { LibraryRecord, Member, Message, Project } from "../contracts";
import { PROFILE_VIEWS } from "../memberLibrary";
import { memoryFor } from "../memory";
import nie from "../../references/academician-knowledge/nie.json";
import zhuang from "../../references/academician-knowledge/zhuang.json";

export type Inspiration = {
  id: string;
  title: string;
  kind: string;
  body: string;
  insight: string;
  art: string;
  author: string;
  memberId: string;
  quote?: string;
  source?: string;
  url?: string;
  demo?: boolean;
  photo?: string;
  photoSource?: string;
  credit?: string;
};

export type Material = Omit<Inspiration, "author" | "memberId">;
type Card = Omit<Material, "id"> & { keywords: string };

// 联想问题与资料正文分开，不把教学类比当成角色原话。
const cards: Record<string, Card> = {
  station: {
    keywords: "长城站 南极 考察站 科考站 火星基地 公共舱 共享空间 通高 极地 驻留",
    art: "station", title: "南极长城站的共享大厅", kind: "公开案例",
    body: "任飞在访谈中介绍，长城站生活综合楼里有一处跨两层的大厅。越冬队员能在那里运动、聚会，也能接待其他考察站的来访者。",
    insight: "在长期共同生活的地方，怎样让人路过时就能看见活动，又能自己决定是否加入？",
    source: "清华大学公开访谈 · 任飞",
    url: "https://www.tsinghua.edu.cn/info/1182/129374.htm",
    photo: "assets/brainstorm/station.jpg",
    photoSource: "https://commons.wikimedia.org/wiki/File:Antarctic_Great_Wall_Station.JPG",
    credit: "长城站外景 · Seleonov，2011 · CC0",
  },
  schedule: {
    keywords: "一天的活动 共用空间 共享空间 公共舱 错开 时段 全天 分时 作息 时间表 六人 六名队员 六个人",
    art: "schedule", title: "把一天摊在同一张纸上", kind: "活动推演",
    body: "把一天画成横轴，每个人占一行。用不同颜色标出需要专注、可以交谈和需要腾出场地的时段，再把几行叠起来看。",
    insight: "哪些活动能错开？两种活动之间，收起桌椅和布置场地要留多久？",
  },
  lounge: {
    keywords: "围坐 集体运动 安静 角落 共享空间 公共区 公共舱 独处 交谈",
    art: "lounge", title: "人群的中心与边缘", kind: "空间草图",
    body: "在同一张平面图上试两次摆位。先让所有人围坐讨论，再把座位移到边缘，中央留给需要走动的人。",
    insight: "如果此时有两个人想安静地说话，他们可以去哪里？",
  },
  plan: {
    keywords: "中央 中心留空 中间保持开敞 空间布局 平面图 公共区 动线 开敞 活动范围",
    art: "plan", title: "先把中央留白", kind: "平面推演",
    body: "把固定设施画在平面图的边缘，中央只画出人的活动范围。换一张透明纸，叠上入口、座位与收纳处之间的路线。",
    insight: "有人穿过房间时，哪一组人需要起身让路？试着只挪动一处设施。",
  },
  dome: {
    keywords: "网格穹顶 穹顶 网壳 环向杆件 拱顶 火星基地",
    art: "dome", title: "穹顶下的一整片空地", kind: "形态草图",
    body: "从地面的一圈支点向上画弧，再用几道横向的圆环把弧线串在一起。把人的活动范围画在下面，看看哪些地方需要留空。",
    insight: "从入口一路走到中央，哪些位置最需要保持开敞？",
  },
  structure: {
    keywords: "结构设计 结构方案 支撑 受力 传力 大跨 连接件 连接节点 承重 钢架 杆件 施工",
    art: "structure", title: "沿着一条线找支点", kind: "结构联想",
    body: "在草图上选一处受力点，沿着相连的构件描到支点。再换一种连接方式，叠上第二条路线。",
    insight: "两条路线在哪里分开？哪个连接位置值得先做小样验证？",
  },
  landscape: {
    keywords: "山脊 远处的山 视野 光影 远眺 窗外 景观 驻留半年",
    art: "landscape", title: "坐下来还能看见山吗", kind: "视线草图",
    body: "从坐姿和站姿各画一条望向远方的视线，标出桌沿、窗框和屋顶边缘。再把同一处远景放到两张图里。",
    insight: "换个位置或换个时辰，最想保留的那段景色还在吗？",
  },
  ridge: {
    keywords: "火星山脊 火星地貌 火星地质 夏普山",
    art: "landscape", title: "窗外的夏普山", kind: "火星影像",
    body: "这张影像记录了火星盖尔陨石坑内的夏普山。沿着明暗交界处描出山脊线，试着把它放进公共舱的窗框里。",
    insight: "从队员常坐的位置看出去，哪几根杆件会截断远山的轮廓？",
    photo: "assets/brainstorm/mount-sharp.jpg",
    photoSource: "https://commons.wikimedia.org/wiki/File:PIA19912-MarsCuriosityRover-MountSharp-20151002.jpg",
    credit: "夏普山 · NASA/JPL-Caltech/MSSS · PIA19912，2015（公有领域）",
  },
  window: {
    keywords: "舷窗 调光玻璃 调暗 眩光 刺眼 电致变色 透光量",
    art: "window", title: "从飞机舷窗想到屋顶", kind: "日常类比",
    body: "想象坐在靠窗的位置。把舷窗一点点调暗，观察手边的书页和远处的地平线，试着找出两者都看得清的状态。",
    insight: "如果把这种调节方式搬到屋顶，谁来决定每一处的明暗？",
  },
  light: {
    keywords: "电致变色 变色玻璃 调节透光 调光玻璃 智能调光 电压调节 调节电压 改变电压 加电压 透光量",
    art: "light", title: "电压如何改变窗的明暗", kind: "材料原理",
    body: "施加小电压可以改变电致变色窗的着色程度，随之改变透过玻璃的可见光量。使用者可以手动调节，也可以交给控制系统。",
    insight: "在模型里比较几个明暗状态，看看什么时候既能挡住刺眼的光，又能看清窗外。这项比较只讨论视觉体验。",
    source: "劳伦斯伯克利国家实验室 · 电致变色窗研究",
    url: "https://windows.lbl.gov/publications/advancement-electrochromic-windows",
  },
  material: {
    keywords: "膜材 半透明 漫射 透明玻璃 围护 采光 材料比选 透光 玻璃",
    art: "material", title: "透过光，还是看清景物", kind: "材料比较",
    body: "把一张半透明描图纸和一块透明样片依次举到窗前。观察室内的亮度，再看远处物体的边界。",
    insight: "哪些地方只需要柔和的光，哪些地方还要保留清楚的视野？",
  },
  zones: {
    keywords: "迎光面 迎着阳光 背光的一侧 分区调光 局部调光 整体调光 只调暗 调暗几格",
    art: "zones", title: "只调暗迎光的几格", kind: "待验证设想",
    body: "在同一张屋顶分格图上试两种上色方式。一张整体铺灰，另一张只涂向阳的一侧，把背光面的格子留白。",
    insight: "固定观察位置和光照条件，再比较桌面明暗与远景轮廓，会有什么不同？",
  },
  people: {
    keywords: "用户 人群 需求 体验 使用者 谁来 使用场景 队员",
    art: "people", title: "换一个人的位置", kind: "使用者视角",
    body: "让一位第一次接触方案的人和一位每天使用它的人分别走完整个过程。记下他们各自停下来犹豫的地方。",
    insight: "哪一步对老手很自然，对新手却缺少提示？",
  },
  prototype: {
    keywords: "原型 测试 实验 比较 验证 方案对比 反馈 交互 响应 回应",
    art: "notebook", title: "一次只改变一个条件", kind: "试验笔记",
    body: "做两个只差一个细节的小样，交替给同一个人体验。先记录行为，再听对方描述感受。",
    insight: "看到什么变化，才足以让你重新考虑原来的选择？",
  },
  sequence: {
    keywords: "流程 动作 顺序 延迟 触摸 摸头",
    art: "schedule", title: "把一瞬间画成三格", kind: "动作分镜",
    body: "画下发生之前、发生当下和结束之后。将预期动作与实际反应放在相邻两行，圈出第一次出现差别的时刻。",
    insight: "这里需要让动作更快，还是给人多留一点反应时间？",
  },
  gaze: {
    keywords: "眼动 注视 视线 视点 注意力 焦点 观察",
    art: "gaze", title: "第一眼会落在哪里", kind: "观察练习",
    body: "把一张草图给同伴看几秒，收起来，请对方凭记忆标出最先注意到的三处。再对照你原来想强调的地方。",
    insight: "哪个细节吸引了过多注意？把它弱化后，试着再看一次。",
  },
  division: {
    keywords: "功能分区 分区设计 分类 模块 拆分 组织方式",
    art: "zones", title: "同一组内容，两种分法", kind: "分类练习",
    body: "把要处理的内容分别写在纸条上。先按功能分组，再按实际使用的先后顺序重排，留下两次结果。",
    insight: "哪些纸条总是在一起？哪些会在两种分法之间换位置？",
  },
  recollect: {
    keywords: "经验 以前 之前 上次 记忆 经历 回忆",
    art: "memory", title: "找一段相似的经历", kind: "联想练习",
    body: "回想一次碰到类似困难的经历，记下当时的限制、采取的办法和最后的结果。用另一种颜色标出这次已经变化的条件。",
    insight: "最值得带过来的是具体做法，还是当时发现问题的方式？",
  },
  prompt: {
    keywords: "提问 追问 疑问 目标 定义 前提",
    art: "quote", title: "把结论改写成问题", kind: "反向提问",
    body: "写下一个大家觉得理所当然的判断，在句首加上「什么情况下」，再把它变成一个开放的问题。",
    insight: "哪一种回答最出乎意料？它会改变你原先的判断吗？",
  },
  constraint: {
    keywords: "材料 样片 质感 纹理 表面 触感",
    art: "material", title: "用两块小样比较触感", kind: "材料练习",
    body: "用两种材料做相同形状的小样。先让人只看外观，再请对方触摸，分别记下两次描述里出现的形容词。",
    insight: "哪种材料摸起来和看起来最不一样？这个差异会影响使用吗？",
  },
  timing: {
    keywords: "时间 活动 时长 等待 节奏 耗时",
    art: "schedule", title: "标出那些等待的时刻", kind: "节奏练习",
    body: "按先后顺序画一条时间线，填上每段活动，留白表示等待。把等待时发生的小动作也画进去。",
    insight: "哪些停顿让人有时间思考？哪些停顿让人不知道接下来该做什么？",
  },
};

export function card(id: string): Material {
  const { keywords, ...data } = cards[id];
  return { id: "card/" + id, ...data };
}

function hits(text: string, keywords: string) {
  return keywords.split(" ").filter((word) => text.includes(word)).length;
}

// 只有发言实际提到才展示，课题仅用于同分时优先选择更相关的资料。
function related(text: string, topic: string): Material[] {
  return Object.keys(cards)
    .map((id) => ({ id, score: hits(text, cards[id].keywords), topic: hits(topic, cards[id].keywords) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.topic - a.topic)
    .map(({ id }) => card(id));
}

// 关联词只补充匹配，经历和个人分工仍从资料库读取。
const experience: Record<string, [string, string]> = {
  "微纳卫星太阳翼展开机构设计": ["fairing","收纳 展开机构 整流罩 运载火箭 运输尺寸 杆件分段"],
  "座舱人机交互课程设计": ["window","座舱 舷窗 调光玻璃 电致变色 航空 透光率"],
  "住宅空间适老化评价研究": ["plan", "户型 量测 尺度 空间评价 使用需求 布局 活动范围 适老 公共舱"],
  "校园共享交通优化研究": ["schedule", "交通 共享电动车 停车 调度 资源配置 供需 行为仿真 错开"],
  "工业遗产场景偏好测量研究": ["gaze", "偏好 眼动 视野 光影 注视 体验评价 用户测试 视线 心理需求 远景"],
  "传统壁画数字化复原与展示": ["notebook", "壁画 历史资料 沉浸 复原 分镜 叙事 动画 展示设计"],
};

function projects(memberId: string, text: string): Material[] {
  const person = PROFILE_VIEWS[memberId];
  if (person?.kind !== "personal") return [];
  return person.projects.flatMap((p) => {
    const [art, words] = experience[p.name] ?? ["notebook", p.name];
    if (!text.includes(p.name) && !hits(text, words)) return [];
    return [{
      id: "project/" + memberId + "/" + p.name, title: p.name, kind: "项目经历", art,
      body: p.content + "\n" + person.name + "参与了" + p.myRole,
      insight: "可迁移经验（AI 归纳）　" + p.transferable,
      source: person.name + " · 资料库 · 项目经验",
    }];
  });
}

// 用知识条目的主题定位原文，再沿 sourceId 查找可公开的出处。启发问题单独展示。
const research = [
  {
    file: nie, prefix: "大跨度结构体系", art: "structure", title: "让结构跨得更远",
    keywords: "跨度 大跨 重载 支柱 网格穹顶 无柱",
    insight: "如果希望中间少设支柱，可以先对比哪两种传力路线？",
  },
  {
    file: nie, prefix: "结构连接与节点设计", art: "structure", title: "构件如何连成整体",
    keywords: "连接节点 杆件 节点设计 传力路径 组合结构",
    insight: "在当前的构想里，哪些连接关系还没有在草图上画清楚？",
  },
  {
    file: nie, prefix: "先进性与可行性并重", art: "notebook", title: "施工顺序也能启发设计",
    keywords: "施工 装配 安装顺序 建造过程 现场搭建",
    insight: "如果把搭建过程分成三步，最难操作的是哪一步？",
  },
  {
    file: zhuang, prefix: "建筑功能需求分析", art: "plan", title: "先把使用需求排个序",
    keywords: "公共舱 空间需求 共享空间 功能需求 空间组织 空间尺度",
    insight: "使用人数一样，活动内容不同，哪项空间要求会优先改变？",
  },
  {
    file: zhuang, prefix: "建筑环境与使用舒适度", art: "people", title: "记录使用者的感受",
    keywords: "舒适 采光 心理需求 使用体验 空间体验 宜居",
    insight: "两个亮度相同的座位，使用者会喜欢哪一个？还能询问哪些感受？",
  },
  {
    file: zhuang, prefix: "「前策划—后评估」", art: "memory", title: "使用之后再回访",
    keywords: "后评估 现场勘测 使用评价 访谈 运行数据",
    insight: "如果只能在使用一个月后回访一次，最值得记录哪一项变化？",
  },
];

function expertMaterial(memberId: string, text: string, cited: Set<string>): Material[] {
  const entries = research.filter((entry) => entry.file.member.targetRosterId === memberId);
  for (const { file, prefix, art, title, keywords, insight } of entries) {
    if (!hits(text, keywords)) continue;
    const point = file.knowledgePoints.find((k) => k.text.startsWith(prefix));
    if (!point || point.attribution !== "academician" || point.confidence !== "documented" ||
        point.sourceId === "general" || cited.has(point.sourceId)) continue;
    const source = file.sources.find((s) => s.id === point.sourceId && s.displayable !== false);
    if (!source) continue;
    return [{
      id: "research/" + memberId + "/" + prefix, title, kind: "公开资料归纳", art,
      body: point.text, insight, source: source.displayTitle, url: source.url,
    }];
  }
  return [];
}

const segmenter = typeof Intl.Segmenter === "function" && new Intl.Segmenter("zh", { granularity: "word" });
function terms(text: string) {
  if (!segmenter) return new Set<string>();
  const words = Array.from(segmenter.segment(text.toLowerCase()))
    .filter((s) => s.isWordLike && s.segment.length >= 2)
    .map((s) => s.segment);
  return new Set(words.filter((w) => !/^(我们|这个|可以|如何|什么|一个|需要|设计|项目|方案|问题|讨论|建筑学|协作|记录)$/.test(w)));
}

function memory(p: Project, memberId: string, text: string, library: LibraryRecord[]): Material[] {
  if (!library.length || PROFILE_VIEWS[memberId]?.kind !== "personal") return [];
  const words = terms(text);
  if (!words.size) return [];
  const candidates = library
    .filter((r) => r.memberIds.includes(memberId) &&
      (r.projectId !== p.id || r.topicId !== (p.activeTopicId || "initial")))
    .map((record) => {
      const m = memoryFor(record, memberId);
      const keys = terms([record.topic, m.task, ...m.tags].join(" "));
      const score = [...keys].filter((w) => words.has(w)).length;
      return { record, m, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.record.savedAt.localeCompare(a.record.savedAt));
  if (!candidates.length) return [];
  const { record, m } = candidates[0];
  return [{
    id: "memory/" + memberId + "/" + record.id,
    title: m.topic, kind: "协作记忆", art: "memory",
    body: record.topic + "\n" + record.consensus,
    insight: m.task ? "上次认领的任务是「" + m.task + "」。这次还适用吗？" : "两次讨论的前提有什么变化？",
    source: record.projectName + " · 资料库 · 协作记忆",
  }];
}

function bind(item: Material, member: Member, message?: Message): Inspiration {
  return { ...item, author: member.name, memberId: member.id, demo: !message, quote: message?.text };
}

export function ideasFor(p: Project, message: Message, library: LibraryRecord[]): Inspiration[] {
  const { author, text } = message;
  const matches: Material[] = (message.citations ?? []).map((c) => ({
    id: "citation/" + author.id + "/" + c.sourceId,
    title: c.displayTitle, kind: "发言引用", art: "notebook",
    body: text,
    insight: "哪些内容有原文支持？哪些还需要结合当前条件验证？",
    source: c.displayTitle, url: c.url,
  }));
  if (text.includes("长城站")) matches.push(card("station"));
  if (message.kind === "statement") {
    const cited = new Set((message.citations ?? []).map((c) => c.sourceId));
    matches.push(...projects(author.id, text), ...memory(p, author.id, text, library),
      ...expertMaterial(author.id, text, cited));
  }
  if (isMars(p) && /山脊|远处的山|火星地质|视野|山和光影/.test(text)) matches.push(card("ridge"));
  matches.push(...related(text, p.topic));
  if (!matches.length) {
    const title = Array.from(text.trim().replace(/\s+/g, " "));
    const explanation = message.kind === "explanation";
    matches.push({
      id: "quote/" + message.id, title: title.slice(0, 16).join("") + (title.length > 16 ? "…" : ""),
      kind: explanation ? "辅助解释" : "发言摘录", art: "quote",
      body: text,
      insight: explanation ? "这段解释用于帮助理解术语。能用眼前的例子说一遍吗？" : "围绕这段话，你还想补充哪个例子或追问什么？",
      source: "当前话题 · 发言记录",
    });
  }
  return matches.filter((item, i) => matches.findIndex((x) => x.id === item.id) === i)
    .slice(0, 3).map((item) => bind(item, author, message));
}

export function isMars(p: Project): boolean {
  return p.themeChoice === "mars" || p.themeChoice === "mars-dome" ||
    p.themeConfig?.environment === "mars" || p.sceneSpec?.environment.basePreset === "mars-dome" ||
    /火星/.test(p.name + " " + p.topic);
}

export function demoIdeas(p: Project, library: LibraryRecord[]): Inspiration[] {
  const members = p.slots.filter((m): m is Member => !!m);
  if (!members.length) return [];
  const text = p.name + " " + p.topic;
  const mars = isMars(p);
  const result: Inspiration[] = [];
  function add(item: Material, member = members[result.length % members.length]) {
    if (!result.some((x) => x.id === item.id)) result.push(bind(item, member));
  }
  if (mars) add(card("station"), members.find((m) => m.id === "li"));
  for (const m of members) {
    const project = projects(m.id, text)[0] ?? projects(m.id, "户型 视野")[0];
    if (project) add(project, m);
    const past = memory(p, m.id, text, library)[0];
    if (past) add(past, m);
  }
  if (mars) {
    for (const id of ["lounge", "dome", "schedule", "window", "ridge", "people", "zones", "light", "structure", "material"]) {
      add(card(id));
    }
  } else {
    const prompts = ["people", "sequence", "prototype", "gaze", "division", "recollect", "prompt", "constraint"];
    for (const item of [...related(text, ""), ...prompts.map(card)]) {
      if (!result.some((idea) => idea.art === item.art)) add(item);
    }
  }
  return result.slice(0, 9);
}
