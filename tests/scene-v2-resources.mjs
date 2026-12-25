import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const specs = await Promise.all(
  ["mars", "underwater"].map(
    async (kind) =>
      JSON.parse(
        await readFile(
          "artifacts/scene-v2-calibration/" + kind + ".json",
          "utf8",
        ),
      ).spec,
  ),
);
const browser = await chromium.launch({
  channel: "chromium",
  headless: true,
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage(),
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.route("**/api/tripo/projects/*", (r) =>
    r.fulfill({ json: { status: "none" } }),
  );
  await page.route("**/api/v1/ai/**", (r) =>
    r.fulfill({
      json: { text: "测试", positions: [], ideas: [], consensus: "", next: "" },
    }),
  );
  await page.goto("http://127.0.0.1:5174");
  await page.waitForTimeout(6000);
  const readings = [[], []];
  for (let n = 0; n < 12; n++) {
    await page.evaluate(
      async (spec) => {
        const { useStore } = await import("/src/store.ts");
        const state = useStore.getState();
        state.patch(state.active, (p) => ({ ...p, sceneSpec: spec }));
      },
      specs[n % 2],
    );
    await expect(page.locator("main>.room")).toHaveAttribute(
      "data-scene-version",
      "2",
    );
    await page.waitForTimeout(1200);
    readings[n % 2].push(
      Number(await page.locator("main>.room").getAttribute("data-geometries")),
    );
  }
  for (const samples of readings)
    assert.ok(
      Math.max(...samples) - Math.min(...samples) <= 1,
      JSON.stringify(readings),
    );
  assert.deepEqual(errors, []);
  console.log(
    "PASS 12 environment swaps keep geometry counts stable",
    JSON.stringify(readings),
  );
} finally {
  await browser.close();
}
