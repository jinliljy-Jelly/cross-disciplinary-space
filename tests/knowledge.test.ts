import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MEMBER_KNOWLEDGE,
  PERSONAL_BY_MEMBER,
  buildKnowledgePrompt,
  extractCitations,
  selectRefs,
} from "../server/knowledge";
import { offlineReply } from "../src/ai";

test("角色映射：zhou→聂、li→庄，且互不混用", () => {
  assert.equal(MEMBER_KNOWLEDGE.zhou.card.member.id, "nie");
  assert.equal(MEMBER_KNOWLEDGE.li.card.member.id, "zhuang");
  assert.equal(MEMBER_KNOWLEDGE.chen, undefined);
});

test("知识注入：zhou 提示词含聂的文献知识、不含庄的内容", () => {
  const p = buildKnowledgePrompt("zhou");
  assert.ok(p, "zhou 应有知识注入");
  assert.ok(p.includes("聂院士"));
  assert.ok(p.includes("纤维梁"));
  assert.ok(p.includes("疲劳"));
  assert.ok(!p.includes("建筑策划"));
  assert.ok(!p.includes("景观设计学"));
  assert.ok(!p.includes("庄院士"));
});

test("知识注入：li 提示词含庄的文献知识、不含聂的内容", () => {
  const p = buildKnowledgePrompt("li");
  assert.ok(p, "li 应有知识注入");
  assert.ok(p.includes("庄院士"));
  assert.ok(p.includes("建筑策划"));
  assert.ok(p.includes("使用后评估"));
  assert.ok(!p.includes("栓钉"));
  assert.ok(!p.includes("聂院士"));
});

test("非院士成员无知识注入", () => {
  assert.equal(buildKnowledgePrompt("me"), null);
});

test("P5 学生映射：chen→学生 A、lin→Pluto", () => {
  assert.equal(PERSONAL_BY_MEMBER.chen.member.name, "A 同学");
  assert.equal(PERSONAL_BY_MEMBER.lin.member.name, "Pluto");
  assert.equal(PERSONAL_BY_MEMBER.chen.member.discipline, "航空航天工程");
});

test("P5 学生注入：chen 提示词含自己项目、不含他人内容", () => {
  const p = buildKnowledgePrompt("chen");
  assert.ok(p, "chen 应有个人注入");
  assert.ok(p.includes("A 同学"));
  assert.ok(p.includes("微纳卫星太阳翼展开机构设计"));
  assert.ok(p.includes("座舱人机交互课程设计"));
  assert.ok(!p.includes("工业遗产"));
  assert.ok(!p.includes("栓钉"));
  assert.ok(!p.includes("建筑策划"));
  assert.ok(!p.includes("Pluto"));
});

test("P5 学生注入：lin 提示词含项目与兴趣标注、不含他人内容", () => {
  const p = buildKnowledgePrompt("lin");
  assert.ok(p, "lin 应有个人注入");
  assert.ok(p.includes("Pluto"));
  assert.ok(p.includes("工业遗产场景偏好测量研究"));
  assert.ok(p.includes("VR 眼动"));
  assert.ok(p.includes("（兴趣，非熟练技能）"), "兴趣条目应标注非熟练技能");
  assert.ok(!p.includes("校园共享交通"));
  assert.ok(!p.includes("聂院士"));
  assert.ok(!p.includes("庄院士"));
});

test("P5 学生提示词预算 ≤2000 字符且不含院士引用规则", () => {
  for (const id of ["chen", "lin"]) {
    const p = buildKnowledgePrompt(id) as string;
    assert.ok(p.length <= 2000, `${id} prompt ${p.length} 字符超预算`);
    assert.ok(!p.includes("【引用:"), "学生不使用院士引用规则");
  }
});

test("P5 学生回答不产生 citations（引用机制为院士专用）", () => {
  const r = extractCitations("我做过共享交通的调研。【引用: chen-proj0】", "chen");
  assert.equal(r.citations.length, 0);
  assert.ok(!r.text.includes("【引用"));
});

test("P5 院士提示词不含学生项目内容", () => {
  const zhou = buildKnowledgePrompt("zhou") as string;
  const li = buildKnowledgePrompt("li") as string;
  assert.ok(!zhou.includes("校园共享交通"));
  assert.ok(!zhou.includes("Pluto"));
  assert.ok(!li.includes("工业遗产"));
  assert.ok(!li.includes("A 同学"));
});

test("提示词长度受控（≤4000 字符）", () => {
  for (const id of ["zhou", "li"]) {
    const p = buildKnowledgePrompt(id) as string;
    assert.ok(p.length <= 4000, `${id} prompt ${p.length} chars 超预算`);
    assert.ok(p.length > 1000, `${id} prompt 内容过少`);
  }
});

test("提示词中的知识编号全部可引用（本人成果 + 来源可展示）", () => {
  for (const id of ["zhou", "li"]) {
    const sel = selectRefs(id)!;
    const p = buildKnowledgePrompt(id) as string;
    const ids = [...p.matchAll(/\[([a-z]+-(?:kp|me|case)\d+)\]/g)].map((m) => m[1]);
    assert.ok(ids.length > 0);
    const all = [...sel.kps, ...sel.methods, ...sel.cases];
    for (const kid of ids) {
      const ref = all.find((r) => r.id === kid);
      assert.ok(ref, `编号 ${kid} 未在可选集中`);
      assert.equal(ref.confidence, "documented");
      const src = sel.card.sources.find((s) => s.id === ref.sourceId);
      assert.ok(src && src.displayable !== false, `编号 ${kid} 的来源不可展示`);
    }
  }
});

test("提示词包含引用规则且禁止编造文献信息", () => {
  const p = buildKnowledgePrompt("zhou") as string;
  assert.ok(p.includes("【引用: 编号1, 编号2】"));
  assert.ok(p.includes("禁止自行编造编号、论文标题"));
  assert.ok(p.includes("60–80"), "应包含对话长度要求");
  assert.ok(p.includes("优先选标注「文献」的编号"), "应包含文献优先规则");
  assert.ok(p.includes("面对面协作"), "应包含协作场景风格约束");
});

test("引用解析：按 sourceId 去重，最多两条不同来源", () => {
  const { citations } = extractCitations(
    "……【引用：庄院士访谈·前策划后评估与绿色建筑，景观设计学·建筑策划的反思与完善（2017）】",
    "li",
  );
  assert.equal(citations.length, 2);
  assert.equal(citations[0].sourceId, "z8"); // 期刊文献来源优先
  assert.equal(citations[1].sourceId, "z4");
  const sids = new Set(citations.map((c) => c.sourceId));
  assert.equal(sids.size, 2, "两条引用来源必须不同");
});

test("引用解析：来源名匹配真实来源，编造来源被丢弃", () => {
  const { text, citations } = extractCitations(
    "方案要关注连接件的疲劳。【引用：工程力学·组合梁疲劳性能研究综述（2012），纽约时报报道】",
    "zhou",
  );
  assert.ok(!text.includes("【引用"));
  assert.equal(citations.length, 1);
  assert.equal(citations[0].id, "nie-kp15");
  assert.equal(citations[0].sourceId, "n8");
  assert.ok(citations[0].displayTitle.includes("疲劳"));
});

test("引用解析：最多 2 条不同来源，期刊文献来源优先", () => {
  const { citations } = extractCitations(
    "……【引用：中国工程院·聂建国院士人物报道，工程力学·组合梁疲劳性能研究综述（2012），工程力学·钢管混凝土纤维梁模型（2012）】",
    "zhou",
  );
  assert.equal(citations.length, 2);
  assert.equal(citations[0].sourceId, "n8");
  assert.equal(citations[1].sourceId, "n7");
  const sids = new Set(citations.map((c) => c.sourceId));
  assert.equal(sids.size, 2);
});

test("引用解析：无标记时正常返回，不强加引用", () => {
  const { text, citations } = extractCitations("这个方向值得再讨论。", "li");
  assert.equal(citations.length, 0);
  assert.equal(text, "这个方向值得再讨论。");
});

test("引用解析：内联 [编号] 兜底提取并从正文清除", () => {
  const { text, citations } = extractCitations(
    "不亲临现场看不出真问题[nie-kp6]，样机要真跑起来。",
    "zhou",
  );
  assert.ok(!text.includes("[nie-kp6]"), "内联编号应从正文清除");
  assert.equal(citations.length, 1);
  assert.equal(citations[0].id, "nie-kp6");
  // 编造的内联编号同样被丢弃
  const bad = extractCitations("胡编一个[fake-kp1]试试。", "zhou");
  assert.equal(bad.citations.length, 0);
});

test("引用解析：庄院士侧解析正确", () => {
  const { citations } = extractCitations(
    "任务书要先做策划。【引用：景观设计学·建筑策划的反思与完善（2017）】",
    "li",
  );
  assert.equal(citations.length, 1);
  assert.equal(citations[0].sourceId, "z8");
  assert.ok(citations[0].displayTitle.includes("建筑策划"));
});

test("离线模式：zhou/li 的离线回答标注为示例，不冒充真实模型", () => {
  const member = (id: string) =>
    ({ id, name: "x", discipline: "y", model: null, profile: null, kind: "ai" }) as any;
  const base = { topic: "t", text: "t", messages: [], explain: false, discipline: "y" };
  const zhou = offlineReply({ ...base, member: member("zhou") });
  const li = offlineReply({ ...base, member: member("li") });
  assert.ok(zhou.includes("离线"));
  assert.ok(li.includes("离线"));
});

test("文末引用按提示词的编号解析，拒绝跨成员和虚构编号", () => {
  const result = extractCitations("节点疲劳。【引用: nie-kp15, nie-kp15, fake-kp1】", "zhou");
  assert.equal(result.text, "节点疲劳。");
  assert.deepEqual(result.citations.map(c => c.sourceId), ["n8"]);
  assert.equal(extractCitations("【引用：nie-kp15】", "li").citations.length, 0);
  const ref = selectRefs("li")!.kps[0];
  assert.equal(extractCitations("【引用：" + ref.id + "】", "li").citations[0].sourceId, ref.sourceId);
});
