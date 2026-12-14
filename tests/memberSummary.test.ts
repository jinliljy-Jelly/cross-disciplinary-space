import { test } from "node:test";
import assert from "node:assert/strict";
import { memberPositions } from "../src/memberSummary";
import { roster, type Message } from "../src/contracts";
const message = (
  text: string,
  author = roster[1],
  kind: Message["kind"] = "statement",
): Message => ({ id: crypto.randomUUID(), author, text, kind });
test("member positions only use own statements and exclude questions and assisted explanations", () => {
  const messages = [
    message("建议使用舵机。先验证噪声。"),
    message("为什么使用舵机？"),
    message("降低互动压力。", roster[2]),
    message("舵机类似百叶。", roster[1], "explanation"),
  ];
  assert.deepEqual(memberPositions(messages, "chen"), [
    "建议使用舵机。",
    "先验证噪声。",
  ]);
  assert.deepEqual(memberPositions(messages, "me"), []);
});
test("recent points are deduplicated and capped", () => {
  assert.deepEqual(
    memberPositions(
      [message("方案一。方案二。方案三。"), message("方案四。方案二。")],
      "chen",
    ),
    ["方案三。", "方案四。", "方案二。"],
  );
});
