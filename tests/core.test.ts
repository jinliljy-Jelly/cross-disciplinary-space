import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  replaceMember,
  roster,
  responders,
} from "../src/contracts";
import { offlineReply, localSummary } from "../src/ai";
test("unique members and minimum capacity", () => {
  const p = createProject("a", "b");
  // P5/P6：新建项目默认四 Agent 入座（两院士 + 两学生）
  assert.deepEqual(
    p.slots.filter(Boolean).map((m) => m!.id),
    ["zhou", "chen", "lin", "li"],
  );
  assert.throws(() => replaceMember(p, 0, roster[1])); // 重复成员不可入座（chen 已在槽 1）
  const q = replaceMember(p, 0, null);
  assert.equal(q.slots.filter(Boolean).length, 3);
  const r = replaceMember(q, 3, null);
  assert.equal(r.slots.filter(Boolean).length, 2);
  assert.throws(() => replaceMember(r, 2, null)); // 至少保留两人
});
test("routing and discipline boundaries", () => {
  const p = createProject("a", "b", true);
  assert.deepEqual(
    responders(p).map((m) => m.id),
    ["zhou", "chen", "lin"],
  );
  assert.deepEqual(
    responders(p, "chen").map((m) => m.id),
    ["chen"],
  );
  assert.equal(responders(p, "missing").length, 0);
});
test("explanation does not imply consensus", () => {
  assert.match(
    offlineReply({
      member: roster[1],
      text: "??",
      topic: "??",
      messages: [],
      explain: true,
      discipline: "建筑学",
    }),
    /百叶/,
  );
  assert.equal(localSummary([]).consensus, "尚未达成共识");
});


test("topic migration and independent records",async()=>{
 const {appendTopic,selectTopic,projectTopics}=await import("../src/contracts");
 let p=createProject("project","first");p.opened=true;p.draft="first draft";
 p.messages=[{id:"m1",text:"original",kind:"statement",author:roster[1]}];
 const first=projectTopics(p)[0].id;
 p=appendTopic(p,"second");
 assert.equal(p.topic,"second");assert.equal(p.messages.length,0);assert.equal(p.draft,"");
 const second=p.activeTopicId!;p.draft="second draft";
 p=selectTopic(p,first);assert.equal(p.messages[0].text,"original");assert.equal(p.draft,"first draft");
 p=selectTopic(p,second);assert.equal(p.draft,"second draft");
 assert.equal(projectTopics(appendTopic(p," second ")).length,2);
 assert.equal(appendTopic(p,"   "),p);
});
