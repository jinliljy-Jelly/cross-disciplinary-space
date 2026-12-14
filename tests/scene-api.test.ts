import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerSceneCompose } from "../server/sceneCompose";
import { exampleScene } from "../src/scene/examples";
test("compose repairs once and returns validated request-bound response without Tripo", async () => {
  const app = Fastify();
  await registerSceneCompose(app);
  const original = globalThis.fetch;
  const old = process.env.AI_API_KEY;
  process.env.AI_API_KEY = "test-only";
  let calls = 0;
  globalThis.fetch = (async (url: any) => {
    assert.ok(String(url).endsWith("/chat/completions"));
    calls++;
    const spec = exampleScene("museum");
    if(calls===1)spec.instances[0].definition="missing";
    return Response.json({
      choices: [{ message: { content: JSON.stringify(spec) } }],
    });
  }) as typeof fetch;
  try {
    const r = await app.inject({
      method: "POST",
      url: "/api/v1/ai/scene-compose",
      payload: {
        name: "展馆",
        topic: "展陈",
        description: "展台与雕塑",
        seed: 8,
        requestId: "r1",
        projectId: "p1",
      },
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().requestId, "r1");
    assert.equal(r.json().spec.seed, 8);
    assert.equal(calls, 2);
    assert.equal(r.json().warnings.length, 1);
  } finally {
    globalThis.fetch = original;
    if (old) process.env.AI_API_KEY = old;
    else delete process.env.AI_API_KEY;
    await app.close();
  }
});
