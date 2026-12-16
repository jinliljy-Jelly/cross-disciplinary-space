import { test } from "node:test";
import assert from "node:assert/strict";
import { randomFillSync } from "node:crypto";
import { createProject, appendTopic, uid } from "../src/contracts";

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function withCrypto(value: unknown, run: () => void) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { configurable: true, value });
  try { run(); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, "crypto", descriptor);
    else Reflect.deleteProperty(globalThis, "crypto");
  }
}
test("secure contexts retain the native randomUUID method and its receiver", () => {
  const expected = "67bc1234-1234-4234-8234-123456789abc";
  const api = { randomUUID() { assert.equal(this, api); return expected; } };
  withCrypto(api, () => assert.equal(uid(), expected));
});
test("HTTP without randomUUID creates valid unique UUIDs, projects and topics", () => {
  withCrypto({ getRandomValues(array: Uint8Array) { return randomFillSync(array); } }, () => {
    const ids = Array.from({ length: 1000 }, () => uid());
    ids.forEach(id => assert.match(id, uuidV4));
    assert.equal(new Set(ids).size, ids.length);
    const project = createProject("HTTP project", "first question");
    assert.match(project.id, uuidV4);
    const updated = appendTopic(project, "another question");
    assert.match(updated.activeTopicId!, uuidV4);
    assert.notEqual(updated.activeTopicId, project.id);
  });
});
test("fallback sets UUID version and variant bits even with zero random bytes", () => {
  withCrypto({ getRandomValues(array: Uint8Array) { return array.fill(0); } }, () => {
    assert.equal(uid(), "00000000-0000-4000-8000-000000000000");
  });
});
test("legacy browsers without crypto do not crash when creating record IDs", () => {
  withCrypto(undefined, () => { assert.match(uid(), uuidV4); assert.match(createProject("a", "b").id, uuidV4); });
});
