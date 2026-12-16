import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { chromium, expect } from "@playwright/test";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const app = Fastify();
await app.register(fastifyStatic, { root: resolve("dist") });
await app.listen({ host: "127.0.0.1", port: 0 });
const port = app.server.address().port;
const browser = await chromium.launch({
  channel: "chromium", headless: true,
  args: ["--host-resolver-rules=MAP uuid-http.test 127.0.0.1", "--no-proxy-server", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
try {
  await page.route("**/api/**", route => route.fulfill({ json: { text: "test", ideas: [], positions: [], consensus: "", next: "", status: "none" } }));
  await page.goto("http://uuid-http.test:" + port);
  const context = await page.evaluate(() => ({ secure: isSecureContext, uuid: typeof crypto.randomUUID, random: typeof crypto.getRandomValues }));
  assert.equal(context.secure, false);
  assert.equal(context.uuid, "undefined");
  assert.equal(context.random, "function");
  await expect(page.getByRole("button", { name: "切换项目⌄" })).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "切换项目⌄" }).click();
  await page.getByRole("button", { name: "＋ 新建项目" }).click();
  await page.locator(".modal input").fill("HTTP 初始化兼容");
  await page.locator(".modal textarea").first().fill("普通 HTTP 能否创建项目？");
  await page.getByRole("button", { name: /创建并进入/ }).click();
  await expect(page.locator(".project-control")).toContainText("HTTP 初始化兼容");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.locator(".project-control")).toContainText("HTTP 初始化兼容");
  assert.deepEqual(errors, []);
  console.log("PASS HTTP insecure context, missing randomUUID, startup, project creation and reload", context);
} finally { await browser.close(); await app.close(); }
