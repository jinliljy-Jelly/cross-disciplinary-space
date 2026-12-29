import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { request as httpRequest } from "node:http";
import { registerSceneCompose } from "../server/sceneCompose";
import { exampleSceneV2, examplePlan } from "../src/scene/examplesV2";
import type { SceneSpec } from "../src/scene/spec";
const payload = {
  name: "展馆",
  topic: "展陈",
  description: "开放展台与雕塑",
  seed: 8,
  requestId: "r1",
  projectId: "p1",
};
const museumPlan = () => ({
  ...examplePlan("museum"),
  requirements: [
    { name: "展品", definition: "exhibit", role: "core", count: 1, required: true },
  ],
});
test("two-stage compose enforces shared repair budget, streaming, cancellation and no Tripo", async (t) => {
  const original = globalThis.fetch,
    old = process.env.AI_API_KEY;
  process.env.AI_API_KEY = "test-only";
  const app = Fastify();
  await registerSceneCompose(app, { timeoutMs: 80 });
  let calls = 0,
    queue: any[] = [],
    fail = false,
    hang = false;
  globalThis.fetch = (async (url: any, init: any) => {
    assert.ok(String(url).endsWith("/chat/completions"));
    calls++;
    if (fail) throw Error("network");
    if (hang)
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          "abort",
          () => reject(new Error("aborted")),
          { once: true },
        );
      });
    const value = queue.shift();
    return Response.json({
      choices: [
        {
          message: {
            content: typeof value === "string" ? value : JSON.stringify(value),
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 20 },
    });
  }) as typeof fetch;
  let client = 0;
  const send = async (stream = false, description = payload.description) => {
    calls = 0;
    return app.inject({
      method: "POST",
      url: "/api/v1/ai/scene-compose",
      payload: { ...payload, description },
      headers: {
        "x-test": "yes",
        ...(stream ? { accept: "application/x-ndjson" } : {}),
      },
      remoteAddress: `127.0.0.${++client}`,
    });
  };
  try {
    await t.test(
      "valid planning and modeling returns persisted plan and actual usage",
      async () => {
        queue = [museumPlan(), exampleSceneV2("museum")];
        const r = await send();
        assert.equal(r.statusCode, 200, r.body);
        const data = r.json();
        assert.equal(calls, 2);
        assert.equal(data.spec.version, 2);
        assert.equal(data.spec.seed, 8);
        assert.deepEqual(data.plan, data.spec.plan);
        assert.ok(!("requirements" in data.spec.plan));
        assert.equal(data.metrics.calls, 2);
        assert.equal(data.metrics.promptTokens, 20);
        assert.equal(data.metrics.completionTokens, 40);
        assert.ok(data.quality.triangles > 0);
      },
    );
    await t.test("bad plan gets one repair before modeling", async () => {
      queue = [{}, museumPlan(), exampleSceneV2("museum")];
      const r = await send();
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(calls, 3);
    });
    await t.test("bad geometry repairs modeling only", async () => {
      const invalid = exampleSceneV2("museum");
      const corrected = { ...invalid.instances[0] };
      invalid.instances[0].definition = "missing";
      queue = [museumPlan(), invalid, { instances: [corrected] }];
      const r = await send();
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(calls, 3);
      const { spec } = r.json();
      assert.equal(spec.instances[0].definition, corrected.definition);
      assert.deepEqual(spec.definitions, invalid.definitions);
      assert.deepEqual(spec.instances.slice(1), invalid.instances.slice(1));
    });
    await t.test("glass alias and omitted tabletop instance are repaired locally", async () => {
      const model = exampleSceneV2("museum");
      model.instances = model.instances.filter((i) => i.role !== "core");
      const glass = { ...model.materials[1], glass: true, opacity: 0.35, ior: 1.45 };
      model.materials[1] = glass;
      queue = [museumPlan(), model];
      const r = await send();
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(calls, 2);
      const { spec }: { spec: SceneSpec } = r.json();
      assert.equal(spec.materials[1].finish, "glass");
      assert.equal(spec.materials[1].opacity, 0.35);
      assert.ok(!("glass" in spec.materials[1]));
      assert.deepEqual(
        spec.instances.filter((i) => i.role === "core").map((i) => i.definition),
        ["exhibit"],
      );
    });
    await t.test("an unrelated repair cannot replace a safe preview missing a walkway", async () => {
      const plan = museumPlan();
      plan.requirements.push({
        name: "木栈桥",
        definition: "walkway",
        role: "environment",
        count: 1,
        required: false,
      });
      const model = exampleSceneV2("museum");
      const unrelated = { ...model.instances[0], definition: "plinth" };
      queue = [plan, model, { instances: [unrelated] }];
      const r = await send(false, "开放展台与雕塑，配一座木栈桥");
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(calls, 3);
      const { spec, diagnostics } = r.json();
      assert.deepEqual(spec.instances, model.instances);
      assert.ok(diagnostics.some((d: { kind: string }) => d.kind === "missing"));
    });
    await t.test("repair allowance shared across phases", async () => {
      queue = [{}, museumPlan(), {}];
      const r = await send();
      assert.equal(r.statusCode, 422);
      assert.equal(calls, 3);
    });
    await t.test(
      "NDJSON reports real ordered phases and a bound result",
      async () => {
        queue = [museumPlan(), exampleSceneV2("museum")];
        const r = await send(true);
        const events = r.body
          .trim()
          .split("\n")
          .map((l) => JSON.parse(l));
        assert.deepEqual(
          events.filter((e) => e.type === "progress").map((e) => e.stage),
          ["planning", "modeling", "checking", "preview"],
        );
        const result = events.at(-1);
        assert.equal(result.type, "result");
        assert.equal(result.requestId, "r1");
        assert.equal(result.projectId, "p1");
        assert.equal(calls, 2);
      },
    );
    await t.test("network errors never auto-retry", async () => {
      fail = true;
      const r = await send();
      fail = false;
      assert.equal(r.statusCode, 502);
      assert.equal(calls, 1);
    });
    await t.test(
      "overall timeout aborts current request and never starts modeling",
      async () => {
        hang = true;
        const r = await send();
        hang = false;
        assert.equal(r.statusCode, 504);
        assert.equal(calls, 1);
      },
    );
    await t.test("invalid request incurs no model calls", async () => {
      calls = 0;
      const r = await app.inject({
        method: "POST",
        url: "/api/v1/ai/scene-compose",
        payload: { ...payload, description: "" },
      });
      assert.equal(r.statusCode, 400);
      assert.equal(calls, 0);
    });
  } finally {
    globalThis.fetch = original;
    if (old) process.env.AI_API_KEY = old;
    else delete process.env.AI_API_KEY;
    await app.close();
  }
});

test("disconnecting a streaming client aborts upstream and prevents the second model call", async () => {
  const original = globalThis.fetch,
    old = process.env.AI_API_KEY;
  process.env.AI_API_KEY = "test-only";
  const app = Fastify();
  await registerSceneCompose(app, { timeoutMs: 2000 });
  let calls = 0,
    entered!: () => void,
    aborted!: () => void;
  const began = new Promise<void>((resolve) => (entered = resolve)),
    stopped = new Promise<void>((resolve) => (aborted = resolve));
  globalThis.fetch = (async (_url: any, init: any) => {
    calls++;
    entered();
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener(
        "abort",
        () => {
          aborted();
          reject(Error("abort"));
        },
        { once: true },
      );
    });
  }) as typeof fetch;
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address() as { port: number };
    const data = JSON.stringify(payload);
    const request = httpRequest({
      host: "127.0.0.1",
      port: address.port,
      path: "/api/v1/ai/scene-compose",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/x-ndjson",
        "Content-Length": Buffer.byteLength(data),
      },
    });
    request.on("error", () => {});
    request.on("response", (r) => {
      r.on("error", () => {});
      r.resume();
    });
    request.end(data);
    await began;
    request.destroy();
    await Promise.race([
      stopped,
      new Promise((_resolve, reject) =>
        setTimeout(() => reject(Error("upstream not aborted")), 1000),
      ),
    ]);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    if (old) process.env.AI_API_KEY = old;
    else delete process.env.AI_API_KEY;
    await app.close();
  }
});
