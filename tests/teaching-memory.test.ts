import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMemory, memoryFor, recentMemories } from "../src/teaching/memory";
import {
  createProject,
  type LibraryRecord,
  type Message,
} from "../src/teaching/contracts";
import { buildPersonalPrompt } from "../server/knowledge";

const project = createProject("火星基地", "讨论主题".repeat(15));
const statement = (id: string, text: string): Message => ({
  id,
  author: project.slots.find((m) => m?.id === id)!,
  kind: "statement",
  source: "human",
  text,
});
const old: LibraryRecord = {
  id: "old",
  projectId: project.id,
  projectName: project.name,
  topicId: "t",
  topic: project.topic,
  participants: [],
  memberIds: ["chen", "lin"],
  savedAt: "2026-01-01",
  positions: ["一", "二", "三", "四"],
  consensus: "共同方案".repeat(30),
  next: "讨论计划".repeat(100),
};

test("本人确认的任务、标签与提示词按成员隔离", () => {
  const summary = {
    ...old,
    memory: {
      topic: "基地动线",
      consensus: "先开展测试",
      members: {
        chen: {
          task: "我负责眼动实验",
          tags: ["动线", "动线", "仿真", "设计"],
        },
        lin: { task: "我负责眼动实验", tags: ["VR", "眼动"] },
      },
    },
  };
  const memory = buildMemory(
    project.topic,
    summary,
    [
      statement("chen", "我来绘制动线图。"),
      statement("lin", "我负责眼动实验。"),
    ],
    old.memberIds,
  );
  assert.equal(memory.members.chen.task, "我来绘制动线图");
  assert.deepEqual(memory.members.chen.tags, ["动线", "仿真", "设计"]);
  assert.equal(memory.members.lin.task, "我负责眼动实验");
  const prompt = buildPersonalPrompt(
    "chen",
    recentMemories([{ ...old, memory }], "chen"),
  )!;
  assert.ok(prompt.includes("我来绘制动线图"));
  assert.ok(!prompt.includes("我负责眼动实验"));
});

test("不把疑问、辅助解释、建议和其他成员的发言当成本人任务", () => {
  const memory = buildMemory(
    project.topic,
    { ...old, consensus: "尚未达成共识" },
    [
      statement("chen", "我来画图吗？我先提个思路。建议由我负责测试。"),
      { ...statement("chen", "我负责绘图。"), kind: "explanation" },
      statement("lin", "我来建模。"),
    ],
    old.memberIds,
  );
  assert.equal(memory.members.chen.task, "");
  assert.equal(memory.consensus, "尚未达成共识");
});

test("旧记录限长预览，保留完整内容，按日期取本人最近三条", () => {
  const view = memoryFor(old, "chen");
  assert.equal(view.task, "");
  assert.equal(view.topic.length, 25);
  assert.equal(view.consensus.length, 50);
  assert.equal(old.positions.length, 4);
  assert.equal(old.consensus.length, 120);
  const records = [1, 3, 2, 4, 5].map((n) => ({
    ...old,
    savedAt: "2026-01-0" + n,
    memberIds: n === 5 ? ["lin"] : ["chen"],
    topic: "任务" + n,
  }));
  const memories = recentMemories(records, "chen");
  assert.deepEqual(
    memories.map((m) => m.topic),
    ["任务4", "任务3", "任务2"],
  );
  assert.ok(memories.every((m) => m.next.length <= 120));
  const prompt = buildPersonalPrompt("chen", memories)!;
  assert.ok(prompt.length <= 2000 && prompt.includes("任务4"));
});

test("离线模式可生成带关键词的个人预览，保留未截断原文", () => {
  const text = "我负责" + "空间布局".repeat(22);
  const msg = statement("chen", text);
  const memory = buildMemory(old.topic, old, [msg], old.memberIds);
  assert.equal(memory.members.chen.task.length, 40);
  assert.ok(memory.members.chen.tags.includes("空间布局"));
  assert.equal(msg.text, text);
});

test("只有本人实践自述进入下一次个人协作，不采信自动发言和代笔", () => {
  const memory = buildMemory(old.topic, old, [
    statement("chen", "我试过两种灯罩，第二种眩光更小。"),
    {...statement("chen", "我负责建模。"), source:"ai"},
    {...statement("chen", "我完成了访谈。"), source:"agent"},
  ], old.memberIds);
  assert.equal(memory.members.chen.task, "");
  const records = [{...old,memory}];
  const prompt = buildPersonalPrompt("chen",recentMemories(records,"chen"))!;
  assert.ok(prompt.includes("第二种眩光更小"));
  assert.ok(!prompt.includes("完成了访谈"));
  assert.ok(!JSON.stringify(recentMemories(records,"lin")).includes("灯罩"));
});
