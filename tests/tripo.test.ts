import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
test("Tripo submits once, saves GLB, reuses after restart and enforces daily cap", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "tripo-test-"));
  process.env.TRIPO_DATA_DIR = dir;
  process.env.TRIPO_API_KEY = "test-only";
  process.env.TRIPO_DAILY_LIMIT = "1";
  const original = globalThis.fetch;
  let submissions = 0;
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).endsWith("/generation/text-to-model")) {
      submissions++;
      const body = JSON.parse(init.body);
      assert.equal(body.model, "P1-20260311");
      assert.equal(body.face_limit, 8000);
      assert.ok(body.prompt.includes("blue museum pavilion"));
      return Response.json({ code: 0, data: { task_id: "test-task" } });
    }
    if (String(url).includes("/tasks/"))
      return Response.json({
        code: 0,
        data: {
          status: "success",
          progress: 100,
          credits_consumed: 40,
          cost_amount: 0.4,
          output: { model_url: "https://asset.test/model.glb" },
        },
      });
    return new Response(Buffer.from("glTFtest-model"));
  }) as typeof fetch;
  const { registerTripo } = await import("../server/tripo");
  let app = Fastify();
  await registerTripo(app);
  const id = crypto.randomUUID(),
    route = "/api/tripo/projects/" + id,
    payload = {
      name: "test",
      topic: "test",
      confirm: true,
      sceneDescription: "blue museum pavilion",
    };
  try {
    const responses = await Promise.all([
      app.inject({ method: "POST", url: route, payload }),
      app.inject({ method: "POST", url: route, payload }),
    ]);
    assert.ok(responses.some((r) => r.statusCode === 200));
    assert.equal(submissions, 1);
    assert.equal(
      (await app.inject({ method: "POST", url: route, payload })).statusCode,
      200,
    );
    assert.equal(submissions, 1);
    const ready = (await app.inject(route)).json();
    assert.equal(ready.status, "ready");
    assert.equal(ready.credits, 40);
    assert.equal((await app.inject(ready.url)).body, "glTFtest-model");
    await app.close();
    app = Fastify();
    await registerTripo(app);
    assert.equal((await app.inject(route)).json().status, "ready");
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/api/tripo/projects/" + crypto.randomUUID(),
          payload,
        })
      ).statusCode,
      429,
    );
    assert.equal(submissions, 1);
    console.log("No real Tripo calls or charges");
  } finally {
    globalThis.fetch = original;
    delete process.env.TRIPO_API_KEY;
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
