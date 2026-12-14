import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScene, fitSceneLayout } from "../src/scene/builder";
import { parseScene } from "../src/scene/spec";
import { exampleScene } from "../src/scene/examples";
import { InstancedMesh } from "three";
test("three distinct generic scenes render within budgets with shared instances", () => {
  for (const kind of ["mars", "museum", "garden"] as const) {
    const spec = exampleScene(kind);
    const b = buildScene(spec);
    assert.ok(b.meshCount > 20 && b.meshCount <= 300);
    assert.ok(b.triangles <= 150000);
    assert.ok(b.root.children.some((o) => o instanceof InstancedMesh));
    assert.ok(b.core.children.length === 1);
    b.dispose();
    b.dispose();
  }
});
test("unknown references, arbitrary geometry, invalid values and excessive nesting rejected", () => {
  const s = exampleScene("museum");
  const missing = structuredClone(s);
  missing.instances[0].definition = "missing";
  assert.throws(() => buildScene(missing));
  const invalid: any = structuredClone(s);
  invalid.definitions[0].node.children[0].geometry.type = "execute-js";
  assert.throws(() => parseScene(invalid));
  const bad = structuredClone(s);
  bad.instances[0].scale = [-1, 1, 1];
  assert.throws(() => parseScene(bad));
  const deep: any = structuredClone(s);
  let n = deep.definitions[0].node;
  for (let i = 0; i < 5; i++) n = { kind: "group", children: [n] };
  deep.definitions[0].node = n;
  assert.throws(() => parseScene(deep));
  const zero: any = structuredClone(s);
  zero.instances[0].scale = [1e-300, 1, 1];
  assert.throws(() => parseScene(zero));
});
test("protected area and scene bounds reject intersecting geometry, not only object origins", () => {
  const s = exampleScene("museum");
  s.instances[0].position = [0, 0, 0];
  assert.throws(() => buildScene(s), /保护区/);
  const b = exampleScene("museum");
  b.instances[0].position = [30, 0, 0];
  assert.throws(() => buildScene(b), /边界/);
});
test("budget counts every instantiated part", () => {
  const s = exampleScene("museum");
  s.instances = Array.from({ length: 100 }, (_, i) => ({
    ...s.instances[0],
    id: "instance-" + i,
    definition: "wall",
  }));
  assert.ok(parseScene(s)); // 300 mesh parts.
  const wall = s.definitions.find((d) => d.id === "wall")!;
  wall.node = {
    kind: "group",
    children: [wall.node, wall.node],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };
  assert.throws(() => parseScene(s), /300/);
});
test("identical persisted spec rebuilds with matching budgets and transforms", () => {
  const a = buildScene(exampleScene("mars", 7)),
    b = buildScene(JSON.parse(JSON.stringify(a.spec)));
  assert.equal(a.meshCount, b.meshCount);
  assert.equal(a.triangles, b.triangles);
  assert.equal(JSON.stringify(a.spec), JSON.stringify(b.spec));
  a.dispose();
  b.dispose();
});

test("layout grounding and avoidance preserve AI geometry and produce a strict valid result", () => {
  const scene = exampleScene("museum");
  scene.instances[0].position = [0, -1, 0];
  const fit = fitSceneLayout(scene);
  assert.ok(fit.warnings.length > 0);
  assert.deepEqual(fit.spec.definitions, scene.definitions);
  const b = buildScene(fit.spec);
  b.dispose();
});
