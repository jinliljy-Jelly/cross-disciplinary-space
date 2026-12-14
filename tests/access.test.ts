import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAccessGate } from "../server/access";

test("access gate disabled when ACCESS_PASSWORD unset", async () => {
  const saved = process.env.ACCESS_PASSWORD;
  delete process.env.ACCESS_PASSWORD;
  const app = Fastify();
  await registerAccessGate(app);
  app.get("/api/v1/ping", async () => ({ pong: true }));
  try {
    const r = await app.inject({ method: "GET", url: "/api/v1/ping" });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().pong, true);
  } finally {
    if (saved) process.env.ACCESS_PASSWORD = saved;
    await app.close();
  }
});

test("access gate protects pages, assets and API; login issues working cookie", async () => {
  const saved = process.env.ACCESS_PASSWORD;
  process.env.ACCESS_PASSWORD = "secret-pw";
  const app: FastifyInstance = Fastify();
  await registerAccessGate(app);
  app.get("/api/v1/ping", async () => ({ pong: true }));
  app.get("/", async () => "home");
  app.get("/api/v1/health", async () => ({ ok: true }));
  const wrong = { method: "POST", url: "/api/auth/login", payload: { password: "nope" } };
  const right = { method: "POST", url: "/api/auth/login", payload: { password: "secret-pw" } };
  try {
    // unauthenticated page redirects to /login
    const page = await app.inject({ method: "GET", url: "/" });
    assert.equal(page.statusCode, 302);
    assert.equal(page.headers.location, "/login");

    // unauthenticated API returns 401 JSON
    const api = await app.inject({ method: "GET", url: "/api/v1/ping" });
    assert.equal(api.statusCode, 401);
    assert.equal(api.json().error, "未登录");

    // login page is public
    const loginPage = await app.inject({ method: "GET", url: "/login" });
    assert.equal(loginPage.statusCode, 200);
    assert.ok(loginPage.body.includes("访问口令"));

    // health stays public
    const health = await app.inject({ method: "GET", url: "/api/v1/health" });
    assert.notEqual(health.statusCode, 401);

    // wrong password rejected
    const bad = await app.inject(wrong);
    assert.equal(bad.statusCode, 401);
    assert.equal(bad.json().error, "口令不正确");

    // correct password sets HttpOnly cookie
    const good = await app.inject(right);
    assert.equal(good.statusCode, 200);
    const setCookie = good.headers["set-cookie"];
    const cookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    assert.ok(cookie, "set-cookie missing");
    assert.ok(/HttpOnly/.test(String(cookie)));
    assert.ok(/SameSite=Lax/.test(String(cookie)));
    assert.ok(!String(cookie).includes("secret-pw"));

    // cookie value works for both pages and API
    const token = String(cookie).split(";")[0];
    const authedPage = await app.inject({
      method: "GET",
      url: "/",
      headers: { cookie: token },
    });
    assert.equal(authedPage.statusCode, 200);

    const authedApi = await app.inject({
      method: "GET",
      url: "/api/v1/ping",
      headers: { cookie: token },
    });
    assert.equal(authedApi.statusCode, 200);
    assert.equal(authedApi.json().pong, true);

    // garbage cookie value is rejected
    const garbage = await app.inject({
      method: "GET",
      url: "/api/v1/ping",
      headers: { cookie: COOKIE_GARBAGE },
    });
    assert.equal(garbage.statusCode, 401);

    // logout clears the cookie
    const out = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: token },
    });
    assert.equal(out.statusCode, 200);
    const cleared = out.headers["set-cookie"];
    const clearCookie = Array.isArray(cleared) ? cleared[0] : cleared;
    assert.ok(/Max-Age=0/.test(String(clearCookie)));
  } finally {
    if (saved) process.env.ACCESS_PASSWORD = saved;
    else delete process.env.ACCESS_PASSWORD;
    await app.close();
  }
});

const COOKIE_GARBAGE = "cds_access=deadbeefdeadbeefdeadbeefdeadbeef";

test("login endpoint rate limits brute force attempts", async () => {
  const saved = process.env.ACCESS_PASSWORD;
  process.env.ACCESS_PASSWORD = "brute-pw";
  const app = Fastify();
  await registerAccessGate(app);
  try {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const r = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { password: "wrong-" + i },
      });
      last = r.statusCode;
      if (i < 10) assert.equal(r.statusCode, 401);
    }
    assert.equal(last, 429);
  } finally {
    if (saved) process.env.ACCESS_PASSWORD = saved;
    else delete process.env.ACCESS_PASSWORD;
    await app.close();
  }
});
