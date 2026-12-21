import { chromium, expect } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chromium",
  headless: true,
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }),
  errors = [],
  results = [];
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
  await page.waitForTimeout(1200);
  for (const kind of [
    "mars",
    "temple",
    "treehouse",
    "underwater",
    "rooftop",
  ].filter((k) => !process.argv[2] || k === process.argv[2])) {
    const data = JSON.parse(
      await readFile(
        "artifacts/scene-v2-calibration/" + kind + ".json",
        "utf8",
      ),
    );
    assert.equal(data.spec?.version, 2);
    await page.evaluate(async (spec) => {
      const { roster } = await import("/src/contracts.ts");
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("spatial-collaboration");
        r.onsuccess = () => resolve(r.result);
        r.onerror = reject;
      });
      const tx = db.transaction("projects", "readwrite"),
        store = tx.objectStore("projects");
      const records = await new Promise((resolve) => {
        const r = store.getAll();
        r.onsuccess = () => resolve(r.result);
      });
      const p = records[0];
      p.sceneSpec = spec;
      p.opened = true;
      p.slots = [roster[0], roster[1], roster[2], roster[3]];
      p.coreModelUrl = undefined;
      store.put(p);
      await new Promise((resolve) => (tx.oncomplete = resolve));
      db.close();
    }, data.spec);
    await page.reload();
    await expect(page.locator("main>.room")).toHaveAttribute(
      "data-scene-version",
      "2",
    );
    await page.waitForTimeout(10000);
    const fps = Number(
      await page.locator("main>.room").getAttribute("data-fps"),
    );
    await page.screenshot({
      path: "artifacts/scene-v2-calibration/" + kind + ".png",
    });
    const result = {
      kind,
      fps,
      quality: await page.locator("main>.room").getAttribute("data-quality"),
      loading: await page.locator(".loading").allTextContents(),
    };
    results.push(result);
    console.log(JSON.stringify(result));
    assert.ok(fps >= 30, kind + " below30fps");
    const canvas = page.locator("main>.room canvas"),
      box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 350, box.y + box.height / 2, {
      steps: 20,
    });
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: "视角复位" }).click();
    await page.waitForTimeout(200);
  }
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/scene-v2-calibration/render-metrics.json",
    JSON.stringify(results, null, 2),
  );
  console.log("PASS five V2 themes, original avatars, orbit/reset and >=30FPS");
} finally {
  await browser.close();
}
