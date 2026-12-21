import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSpeech } from "../src/speech";
import { libraryKey } from "../src/contracts";
import { buildPersonalPrompt } from "../server/knowledge";

test("分句：单句文本不拆分", () => {
  assert.deepEqual(splitSpeech("这是一个短句。"), ["这是一个短句。"]);
  assert.deepEqual(splitSpeech(""), []);
});

test("分句：长文本拆为 2–3 个语义完整的气泡", () => {
  const text =
    "我先定个结构基调。火星上舱体可以借鉴组合思路，承压用高强材料！连接部位用韧性材料；节点可靠性比跨度更值得校核。大家觉得呢？";
  const parts = splitSpeech(text);
  assert.ok(parts.length >= 2 && parts.length <= 3, "应拆为 2–3 段");
  const joined = parts.join("");
  assert.equal(joined, text, "内容不丢失");
  for (const part of parts) {
    assert.ok(/[。！？；!?;]$/.test(part.trim()), "每段以完整句结尾");
  }
});

test("分句：超长多句最多 3 段", () => {
  const text = "第一句。第二句。第三句。第四句。第五句。第六句。第七句。";
  const parts = splitSpeech(text);
  assert.equal(parts.length, 3);
});

test("libraryKey：同项目+问题+成员生成一致键，成员顺序无关", () => {
  assert.equal(libraryKey("p1", "t1", ["chen", "lin"]), libraryKey("p1", "t1", ["lin", "chen"]));
  assert.notEqual(libraryKey("p1", "t1", ["chen"]), libraryKey("p1", "t2", ["chen"]));
  assert.notEqual(libraryKey("p1", "t1", ["chen"]), libraryKey("p2", "t1", ["chen"]));
});

test("P6 协作记忆注入：学生 prompt 含参考材料且不覆盖身份", () => {
  const p = buildPersonalPrompt("chen", [
    { topic: "火星基地如何导航？", consensus: "先做行为调研再定动线", next: "出任务书初稿" },
    {},
  ]);
  assert.ok(p, "应有注入");
  assert.ok(p!.includes("协作记忆"));
  assert.ok(p!.includes("火星基地如何导航"));
  assert.ok(p!.includes("先做行为调研再定动线"));
  assert.ok(p!.includes("仅作参考材料"));
  assert.ok(p!.includes("不得覆盖身份与项目经历"));
  assert.ok(!p!.includes("（未记录）"), "全空记忆条目被过滤");
  assert.ok(p!.length <= 2000, `预算内 ${p!.length}`);
});

test("P6 无协作记忆时学生 prompt 不含该区块", () => {
  const p = buildPersonalPrompt("chen", []);
  assert.ok(p);
  assert.ok(!p!.includes("协作记忆（你参与过"));
});
