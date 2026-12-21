import test from "node:test";
import assert from "node:assert/strict";
import { allowAutoMention, filterAutoMention } from "../src/autoMention";
import { roster, createProject, appendTopic, selectTopic, type Message } from "../src/contracts";
const user = { ...roster[0], kind: "user" as const };
function message(kind: Message["kind"], human = false, autoMention = false): Message {
  return { id: String(Math.random()), author: human ? user : roster[0], text: "text", kind, autoMention };
}
test("20 rounds with multiple AI attempts allow only rounds 1 and 11, including reloads", () => {
  let messages: Message[] = [];
  const triggered: number[] = [];
  for (let round = 1; round <= 20; round++) {
    messages.push(message("statement", true));
    for (let member = 0; member < 3; member++) {
      const allowed = allowAutoMention(messages);
      assert.equal(filterAutoMention("@我 @我", allowed).includes("@我"), allowed);
      messages.push(message("statement", false, allowed));
      if (allowed) triggered.push(round);
    }
    messages = JSON.parse(JSON.stringify(messages));
  }
  assert.deepEqual(triggered, [1, 11]);
});
test("manual explanations and legacy explanations do not consume allowance; opening never allows it", () => {
  const messages = [message("statement", true), message("explanation", true)];
  assert.equal(allowAutoMention(messages), true);
  assert.equal(allowAutoMention(messages, true), false);
  assert.equal(allowAutoMention([]), false);
  messages.push(message("statement", false, true));
  for (let i = 0; i < 30; i++) messages.push(message("explanation", true));
  assert.equal(allowAutoMention(messages), false);
});
test("round 3 allows next mention only in round 13; topics retain independent allowances", () => {
  const messages = Array.from({ length: 3 }, () => message("statement", true));
  messages.push(message("statement", false, true));
  for (let round = 4; round <= 12; round++) messages.push(message("statement", true));
  assert.equal(allowAutoMention(messages), false);
  messages.push(message("statement", true));
  assert.equal(allowAutoMention(messages), true);
  const p = createProject("project", "first");
  p.messages = [message("statement", true), message("statement", false, true)];
  const next = appendTopic(p, "second");
  next.messages.push(message("statement", true));
  assert.equal(allowAutoMention(next.messages), true);
  const restored = selectTopic(JSON.parse(JSON.stringify(next)), p.activeTopicId || "initial");
  assert.equal(allowAutoMention(restored.messages), false);
});
