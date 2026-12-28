import { test } from "node:test";
import assert from "node:assert/strict";
import { filterAutoMention } from "../src/autoMention";

test("新回复过滤旧分身提及，保留学生提及", () => {
  assert.equal(filterAutoMention("@我 @B同学 看看这个方案。"), "@B同学 看看这个方案。");
});
