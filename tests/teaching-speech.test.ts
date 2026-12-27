import { test } from "node:test";
import assert from "node:assert/strict";
import { turnGapMs, paginateSpeech, speechDuration, splitSpeech } from "../src/teaching/speech";
import { libraryKey } from "../src/teaching/contracts";
import { buildPersonalPrompt } from "../server/knowledge";

test("自动接话停顿随上句长度增加，限制在2.5到4秒", () => {
  assert.equal(turnGapMs("一句话"), 2500);
  assert.equal(turnGapMs("字".repeat(70)), 3300);
  assert.equal(turnGapMs("字".repeat(300)), 4000);
});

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

test("分页：保留能同屏的三个内容块，超限时按原顺序组合", () => {
  const fits = (parts: string[]) => parts.join("").length <= 7;
  const three = ["甲", "中间较长", "乙"];
  assert.deepEqual(paginateSpeech(three, fits), [three]);
  assert.deepEqual(paginateSpeech(["一二三", "四五六七", "八"], fits),
    [["一二三", "四五六七"], ["八"]]);
  assert.deepEqual(paginateSpeech(["第一段很长", "第二段", "末段"], fits),
    [["第一段很长"], ["第二段", "末段"]]);
});

test("分页：末页为引用预留空间，单段按句号、逗号、行末依次切分", () => {
  const fits = (parts: string[], last: boolean) => parts.join("").length <= (last ? 6 : 8);
  assert.deepEqual(paginateSpeech(["一二三", "四五六七"], fits), [["一二三"], ["四五六七"]]);
  const text = "甲乙。丙丁，戊己庚辛壬癸一二三四五六七八九";
  const pages = paginateSpeech([text], fits);
  assert.deepEqual(pages.slice(0, 3), [["甲乙。"], ["丙丁，"], ["戊己庚辛壬癸一二"]]);
  assert.equal(pages.flat().join(""), text);
});

test("所有发言均按字数计时，最后一页留出换人时间", () => {
  assert.equal(speechDuration(["短句"]), 6000);
  assert.equal(speechDuration(["中".repeat(80)], false), 11900);
  assert.equal(speechDuration(["中".repeat(80)]), 13400);
  assert.equal(speechDuration(["长".repeat(200)]), 29000);
});

test("分页：极小高度仍保留原文", () => {
  assert.deepEqual(paginateSpeech(["内容"], () => false), [["内容"]]);
});
