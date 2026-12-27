import test from "node:test";
import assert from "node:assert/strict";
import { createProject, appendTopic, selectTopic, type Message } from "../src/teaching/contracts";
import { clearRecords, transcript } from "../src/teaching/records";
import { recentMemories } from "../src/teaching/memory";

test("清空仅重置当前问题，切换后仍隔离旧记忆", () => {
  const p = createProject("项目", "原问题");
  const m: Message = {id:"1",author:p.slots[1]!,kind:"statement",text:"旧观点",source:"human"};
  p.messages = [m];
  const q = appendTopic(p, "另一个问题");
  q.messages = [m, {...m,id:"2",reference:"1",source:"agent",text:"代笔内容"}];
  q.draft = "未发送";
  const text = transcript(q);
  assert.match(text,/AI 代笔/);
  assert.match(text,/引用第 1 条：旧观点/);
  const reset = clearRecords(q);
  assert.equal(reset.draft, q.draft);
  assert.doesNotMatch(JSON.stringify(reset.topics![1]),/旧观点/);
  const back = selectTopic(reset, "initial");
  assert.equal(back.messages.length,1);
  assert.equal(back.contextSince,undefined);
  const again = selectTopic(back, reset.activeTopicId!);
  assert.equal(again.messages.length,0);
  assert.ok(again.contextSince);
  const memory = {id:"old",memberIds:["chen"],projectId:p.id,projectName:p.name,topicId:"initial",topic:p.topic,savedAt:"2020-01-01T00:00:00.000Z",participants:[],positions:[],consensus:"旧观点",next:"继续"};
  assert.deepEqual(recentMemories([memory],"chen",again.contextSince),[]);
  assert.equal(recentMemories([memory],"chen",back.contextSince).length,1);
});
