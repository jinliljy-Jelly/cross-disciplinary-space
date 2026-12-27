import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDispatchPrompt, parseDispatch, type DispatchInput } from "../server/dispatch";

const candidates: DispatchInput["candidates"] = [
  { id: "zhou", name: "聂院士", discipline: "结构工程", role: "expert" },
  { id: "chen", name: "A 同学", discipline: "建筑学", role: "student" },
  { id: "lin", name: "Pluto", discipline: "建筑学", role: "student" },
  { id: "li", name: "庄院士", discipline: "建筑设计", role: "expert" },
];

const input = (over: Partial<DispatchInput> = {}): DispatchInput => ({
  text: "我觉得应该先做原型",
  candidates,
  messages: [],
  ...over,
});

test("提示词包含在场成员与三位一体的判断要求", () => {
  const p = buildDispatchPrompt(input());
  assert.ok(p.includes("zhou") && p.includes("庄院士"));
  assert.ok(p.includes("mentioned"));
  assert.ok(p.includes("speakers"));
  assert.ok(p.includes("converged"));
  assert.ok(p.includes("默认1人"));
});

test("提示词区分点名与回溯叙述", () => {
  const p = buildDispatchPrompt(input());
  assert.ok(p.includes("A 同学提出过需求"));
  assert.ok(p.includes("不算"));
});

test("提示词禁止院士互相点名", () => {
  const p = buildDispatchPrompt(input());
  assert.ok(p.includes("专家之间不要互相点名"));
  assert.ok(p.includes("专家也不要点名学生"));
});

test("提示词提示学生接专家容易附和", () => {
  const p = buildDispatchPrompt(input());
  assert.ok(p.includes("附和"));
});

test("提示词标注上一位发言者", () => {
  const p = buildDispatchPrompt(input({ lastSpeaker: "zhou" }));
  assert.ok(p.includes("上一位发言者：zhou"));
});

test("解析：只接受在场成员", () => {
  const r = parseDispatch(
    { mentioned: [], speakers: ["zhang", "chen"], converged: false },
    input(),
  );
  assert.ok(r);
  assert.ok(!r.speakers.includes("zhang"));
  assert.ok(r.speakers.includes("chen"));
});

test("解析：人数收敛为 2", () => {
  const r = parseDispatch(
    { mentioned: [], speakers: ["chen", "lin", "li", "zhou"], converged: false },
    input(),
  );
  assert.ok(r);
  assert.equal(r.speakers.length, 2);
});

test("解析：被点名者必须发言且排第一", () => {
  const r = parseDispatch(
    { mentioned: ["li"], speakers: ["chen"], converged: false },
    input(),
  );
  assert.ok(r);
  assert.equal(r.speakers[0], "li");
  assert.ok(r.speakers.includes("chen"));
});

test("解析：converged 只认严格 true", () => {
  const r = parseDispatch({ mentioned: [], speakers: ["chen"], converged: "yes" }, input());
  assert.ok(r);
  assert.equal(r.converged, false);
});

test("解析：模型只给 1 人时保留一人", () => {
  const r = parseDispatch({ mentioned: [], speakers: ["chen"], converged: false }, input());
  assert.ok(r);
  assert.equal(r.speakers.length, 1);
});

test("解析：本轮已说过的人不再被安排", () => {
  const r = parseDispatch(
    { mentioned: [], speakers: ["chen", "lin"], converged: false },
    input({
      candidates: candidates.map((c) =>
        c.id === "chen" || c.id === "lin" ? { ...c, spoken: true } : c,
      ),
    }),
  );
  assert.equal(r, null);
});

test("解析：不安排刚说完的人紧接着再说", () => {
  const r = parseDispatch(
    { mentioned: [], speakers: ["zhou", "chen"], converged: false },
    input({ lastSpeaker: "zhou" }),
  );
  assert.ok(r);
  assert.deepEqual(r.speakers, ["chen"]);
});

test("角色校验，学生之间可交流，空计划保留", () => {
  assert.deepEqual(parseDispatch({speakers:[]}, input())?.speakers, []);
  const r = parseDispatch({speakers:["chen","lin"],moves:{chen:{mode:"research"},lin:{mode:"association",focus:"迁移方法"}}}, input());
  assert.deepEqual(r?.speakers, ["chen","lin"]);
  assert.equal(r?.moves.chen, undefined);
  assert.equal(r?.moves.lin.mode,"association");
  assert.equal(parseDispatch({speakers:["zhou"], moves:{zhou:{mode:"inquiry"}}}, input())?.waitForHuman,true);
});

test("解析：两位学生都被点名时保留点名结果", () => {
  const r = parseDispatch(
    { mentioned: ["chen", "lin"], speakers: ["chen", "lin"], converged: false },
    input(),
  );
  assert.ok(r);
  assert.deepEqual(r.speakers, ["chen", "lin"]);
});

test("解析：完全非法输入返回 null", () => {
  assert.equal(parseDispatch(null, input()), null);
  assert.equal(parseDispatch("bad", input()), null);
});

test("非法成员触发前端单人兜底", () => {
  assert.equal(parseDispatch({speakers:["nobody"]},input()), null);
});

test("解析：提到的成员不在场时忽略", () => {
  const r = parseDispatch(
    { mentioned: ["ghost"], speakers: ["chen", "lin"], converged: false },
    input(),
  );
  assert.ok(r);
  assert.deepEqual(r.mentioned, []);
});

import { modes, teachingPrompt } from "../server/teaching";

test("六种科研指导和八种个人协作意图隔离", () => {
  assert.equal(Object.keys(modes.expert).length, 6);
  assert.equal(Object.keys(modes.student).length, 8);
  for (const [id, role] of [["zhou","expert"],["chen","student"]] as const) {
    for (const [mode, goal] of Object.entries(modes[role])) {
      const plan = parseDispatch({speakers:[id],moves:{[id]:{mode}}}, input());
      assert.equal(plan?.moves[id].mode, mode);
      assert.ok(teachingPrompt(id, mode).includes(goal));
    }
  }
  assert.ok(!teachingPrompt("chen","research").includes(modes.expert.research));
  assert.ok(teachingPrompt("lin",undefined,true).includes("思考线索"));
});

test("刚提出的想法不被旧的评审焦点覆盖，保留可追溯的原话", () => {
  const idea = "用脚步声引导参观者";
  const r = parseDispatch({need:"explore", idea, speakers:["li","chen"], converged:true,
    moves:{li:{mode:"review",focus:"列成本"},chen:{mode:"challenge",focus:"否定声音"}}},
    input({text:idea,messages:[{authorId:"lin",authorName:"Pluto",source:"human",text:idea}]}))!;
  assert.equal(r.moves.li.mode,"explain");
  assert.equal(r.moves.chen.mode,"build");
  assert.equal(r.moves.chen.focus,"");
  assert.equal(r.moves.li.idea,idea);
  assert.equal(r.converged,false);
});

test("直接求知优先讲解，代笔内容不能充当学生原话", () => {
  const r = parseDispatch({need:"understand",idea:"调整间距",speakers:["zhou"],
    moves:{zhou:{mode:"inquiry",focus:"猜数字"}}},
    input({messages:[{authorId:"lin",authorName:"Pluto",source:"agent",text:"调整间距"}]}))!;
  assert.equal(r.moves.zhou.mode,"explain");
  assert.equal(r.moves.zhou.idea,undefined);
  assert.equal(r.waitForHuman,false);
});

test("明确求评和准备验证时仍可批判和实践", () => {
  for (const [need,mode] of [["evaluate","challenge"],["test","prototype"],["extend","association"]]) {
    const r = parseDispatch({need,speakers:["lin"],moves:{lin:{mode,focus:"分析动线"}}},input())!;
    assert.equal(r.moves.lin.mode,mode);
    assert.equal(r.moves.lin.need,need);
    assert.equal(r.moves.lin.focus,"分析动线");
  }
});

import { trimQuiz } from "../server/teaching";
test("更换导师和学生插话不能绕过提问间隔", () => {
  const messages = [{authorId:"zhou",authorName:"导师",text:"你会怎么选？"},
    {authorId:"chen",authorName:"学生",text:"先做模型",source:"human"}];
  const raw = {speakers:["li"], waitForHuman:true,moves:{li:{mode:"inquiry",focus:"继续测验"}}};
  const r = parseDispatch(raw,input({messages}))!;
  assert.equal(r.moves.li.mode,"explain");
  assert.equal(r.moves.li.focus,"");
  assert.equal(r.waitForHuman,false);
  const statement = {authorId:"li",authorName:"导师",text:"解释。"};
  assert.equal(parseDispatch(raw,input({messages:[...messages,statement,statement,statement]}))!.moves.li.mode,"inquiry");
});
test("保留解释和澄清，去掉追加的猜题",()=>{
  const body="把纸折起来，收纳时占的空间就变小了。";
  assert.equal(trimQuiz(body+"你猜，重量会不会变？",false),body);
  assert.equal(trimQuiz(body+"是变重还是变轻？",false),body);
  const clarify=body+"你指的是纸张还是纸盒？";
  assert.equal(trimQuiz(clarify,false),clarify);
  assert.equal(trimQuiz("你想保留什么？",true),"你想保留什么？");
});
