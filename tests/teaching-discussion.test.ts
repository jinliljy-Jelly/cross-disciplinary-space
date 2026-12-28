import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aliases, fallbackSpeakers, mentionByRule, pickSpeakers, planTurn,
  recentForDispatch, sourceLabel, needsHuman, prepareDuringSpeech, toCandidates,
} from "../src/teaching/discussion";
import type { Member } from "../src/teaching/contracts";

const m = (id: string, name: string, kind: "ai" | "user" = "ai"): Member => ({
  id,
  name,
  discipline: "建筑学",
  model: "x",
  profile: "x",
  kind,
});
const zhou = m("zhou", "聂院士");
const li = m("li", "庄院士");
const chen = m("chen", "A 同学");
const lin = m("lin", "Pluto");
const me = m("me", "我", "user");
const all = [zhou, chen, lin, li];

test("不补人，点名去重，最多两位，排除刚发言的人", () => {
  assert.deepEqual(pickSpeakers(all, []), []);
  assert.deepEqual(pickSpeakers(all, ["chen"]), ["chen"]);
  assert.deepEqual(pickSpeakers(all, ["li","chen","chen","lin","zhou"], "li"), ["chen","lin"]);
  assert.deepEqual(fallbackSpeakers({text:"",candidates: [chen]}), ["chen"]);
});

test("导师提问或要求实践后停止自动接力", () => {
  assert.ok(needsHuman({text:"你觉得原因是什么？"}));
  assert.ok(needsHuman({text:"请试一下",waitForHuman:true}));
  assert.ok(needsHuman({text:"先预测"}, "inquiry"));
  assert.ok(!needsHuman({text:"可以继续。"}));
});

test("真人主动代笔能重开讨论，空调度不冷场，仍尊重暂停", async () => {
  const recent = [{authorId:"zhou",authorName:"聂",source:"ai",text:"你怎么想？",mode:"inquiry",stage:"learn"},
    {authorId:"chen",authorName:"A",source:"agent",text:"可以换一种材料",mode:undefined,stage:undefined}] as const;
  const run = (text:string) => planTurn({text, candidates:all,lastSpeaker:"chen",recent:[...recent]},
    async()=>({speakers:[],mentioned:[],converged:false}));
  assert.deepEqual((await run("可以换一种材料")).speakers,["li"]);
  assert.deepEqual((await run("暂停讨论")).speakers,[]);
  assert.deepEqual((await run("谢谢")).speakers,[]);
});

test("后台提前生成，完整阅读之前不能显示回复", async () => {
  let finish!:()=>void;
  const display = new Promise<void>(resolve=>{finish=resolve});
  const events:string[]=[];
  const job=prepareDuringSpeech(display, async()=>{events.push("start");return "done"},()=>events.push("thinking"))
    .then(value=>events.push(value));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,["start"]);
  finish();
  await job;
  assert.deepEqual(events,["start","done"]);
});

test("点名：请 A 同学说说", () => {
  assert.deepEqual(mentionByRule("请 A 同学说说你的看法", all), ["chen"]);
});

test("点名：语音转写丢了空格也能认", () => {
  assert.deepEqual(mentionByRule("请A同学说说", all), ["chen"]);
});

test("点名：A 同学你怎么看", () => {
  assert.deepEqual(mentionByRule("A 同学你怎么看", all), ["chen"]);
});

test("点名：庄老师给点意见", () => {
  assert.deepEqual(mentionByRule("庄老师给点意见吧", all), ["li"]);
});

test("点名：聂老师来补充一下", () => {
  assert.deepEqual(mentionByRule("聂老师来补充一下", all), ["zhou"]);
});

test("不算点名：回溯性叙述", () => {
  assert.deepEqual(mentionByRule("A 同学提出过需求", all), []);
  assert.deepEqual(mentionByRule("刚才庄老师提到成本问题", all), []);
});

test("不算点名：没有称呼", () => {
  assert.deepEqual(mentionByRule("我觉得应该先做原型", all), []);
});

test("点名多人时按出现顺序", () => {
  const ids = mentionByRule("请庄老师先讲讲，再让 A 同学补充", all);
  assert.deepEqual(ids, ["li", "chen"]);
});

test("来源标记：只有 agent 加角标", () => {
  assert.equal(sourceLabel("agent"), "AI 代笔");
  assert.equal(sourceLabel("human"), "");
  assert.equal(sourceLabel("ai"), "");
});

test("别名：院士可被称为老师", () => {
  assert.ok(aliases(zhou).includes("聂老师"));
  assert.ok(aliases(chen).includes("A同学") || aliases(chen).includes("A 同学"));
});

test("调度候选区分专家与学生", () => {
  const c = toCandidates(all, ["chen"]);
  assert.equal(c.find((x) => x.id === "zhou")!.role, "expert");
  assert.equal(c.find((x) => x.id === "chen")!.role, "student");
  assert.equal(c.find((x) => x.id === "chen")!.spoken, true);
});

test("对话历史只取最近的发言，且压到 400 字以内", () => {
  const long = "字".repeat(900);
  const msgs = Array.from({ length: 20 }, (_, i) => ({
    id: String(i),
    author: zhou,
    text: i === 19 ? long : "发言" + i,
    kind: "statement" as const,
  }));
  const r = recentForDispatch(msgs, 12);
  assert.equal(r.length, 12);
  assert.equal(r[11].text.length, 400);
});

test("planTurn：点名仍评估教学意图，尊重点名", async () => {
  let called = false;
  const d = await planTurn(
    { text: "请庄老师说说", candidates: all, recent: [] },
    async () => {
      called = true;
      return { mentioned: [], speakers: ["chen", "lin"], converged: false };
    },
  );
  assert.equal(called, true);
  assert.equal(d.speakers[0], "li");
  assert.equal(d.via, "model");
});

test("planTurn：模型失败时退回兜底，不抛错", async () => {
  const d = await planTurn(
    { text: "我觉得应该先做原型", candidates: all, recent: [] },
    async () => {
      throw Error("网络失败");
    },
  );
  assert.equal(d.speakers.length, 1);
  assert.equal(d.via, "none");
  assert.ok(d.speakers.some((id) => id === "zhou" || id === "li"), "兜底也要有院士");
});

test("planTurn：模型成功时采用模型结果", async () => {
  const d = await planTurn(
    { text: "我觉得应该先做原型", candidates: all, recent: [] },
    async () => ({ mentioned: [], speakers: ["li", "chen"], converged: true }),
  );
  assert.equal(d.via, "model");
  assert.equal(d.converged, true);
  assert.ok(d.speakers.includes("li"));
});

test("补充回合排除原发言者和第一位助手，无人补充时可结束", async () => {
  const input = {text:"还可以从体验来看",recent:[],candidates:all,lastSpeaker:"zhou",spoken:["chen","zhou"]};
  const next = (speakers:string[]) => planTurn(input,async()=>({speakers,mentioned:[],converged:false}));
  assert.deepEqual((await next(["zhou","chen","lin"])).speakers,["lin"]);
  assert.deepEqual((await next([])).speakers,[]);
  assert.deepEqual((await planTurn(input,async()=>{throw Error()})).speakers,[]);
});
