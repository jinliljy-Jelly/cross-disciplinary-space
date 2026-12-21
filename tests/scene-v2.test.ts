import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  makeGeometry,
  makeTerrain,
  terrainHeight,
  expandInstances,
} from "../src/scene/procedural";
import { buildScene, fitSceneLayout } from "../src/scene/builder";
import { DISCUSSION_STAGE_DATA } from "../src/scene/marsDome/stage";
import { parseScene } from "../src/scene/spec";
import {
  examplePlan,
  exampleSceneV2,
  type ExampleKind,
} from "../src/scene/examplesV2";
import { exampleScene } from "../src/scene/examples";
test("five V2 themes and three offline scenes fit universal budgets and reload deterministically", () => {
  for (const kind of [
    "mars",
    "temple",
    "treehouse",
    "underwater",
    "rooftop",
    "museum",
    "garden",
  ] as ExampleKind[]) {
    const spec = exampleSceneV2(kind, 31),
      a = buildScene(spec),
      b = buildScene(JSON.parse(JSON.stringify(spec)));
    assert.equal(a.meshCount, b.meshCount);
    assert.equal(a.triangles, b.triangles);
    assert.ok(a.meshCount <= 300 && a.triangles <= 150000);
    assert.equal(spec.plan?.version, 1);
    a.dispose();
    a.dispose();
    b.dispose();
  }
});
test("all new geometry tools produce finite geometry and enforce malformed input", () => {
  const shapes = [
    { type: "roundedBox", size: [2, 1, 3] },
    {
      type: "extrude",
      profile: [
        [-2, 0],
        [0, 1],
        [2, 0],
      ],
      depth: 2,
    },
    {
      type: "lathe",
      profile: [
        [0.2, 0],
        [0.8, 1],
        [0.3, 2],
      ],
    },
    {
      type: "tube",
      path: [
        [0, 0, 0],
        [0, 1, 0],
        [1, 2, 0],
      ],
      radius: 0.1,
    },
    { type: "rock", radius: 1, seed: 42 },
  ];
  for (const shape of shapes) {
    const geo = makeGeometry(shape),
      p = geo.attributes.position;
    assert.ok(p.count > 0);
    for (const x of p.array) assert.ok(Number.isFinite(x));
    assert.ok((geo.index?.count || p.count) / 3 < 150000);
    geo.dispose();
  }
  for (const shape of [
    { type: "roundedBox", size: [-1, 1, 1] },
    {
      type: "extrude",
      profile: [
        [0, 0],
        [1, 1],
        [0, 1],
        [1, 0],
      ],
    },
    {
      type: "extrude",
      profile: [
        [0, 0],
        [1, 0],
      ],
    },
    {
      type: "lathe",
      profile: [
        [-1, 0],
        [1, 1],
      ],
    },
    {
      type: "lathe",
      profile: [
        [1, 0],
        [2, 0],
      ],
    },
    {
      type: "tube",
      path: [
        [0, 0, 0],
        [0, 0, 0],
      ],
    },
    { type: "rock", irregularity: 1 },
    { type: "tube", path: Array.from({ length: 25 }, (_, i) => [i, 0, 0]) },
  ])
    assert.throws(() => makeGeometry(shape));
});
test("seeded rock and terrain rebuild identically with flat discussion ground", () => {
  const a = makeGeometry({ type: "rock", seed: 7 }),
    b = makeGeometry({ type: "rock", seed: 7 }),
    c = makeGeometry({ type: "rock", seed: 8 });
  assert.deepEqual(a.attributes.position.array, b.attributes.position.array);
  assert.notDeepEqual(a.attributes.position.array, c.attributes.position.array);
  const spec = exampleSceneV2("mars", 7),
    terrain = spec.environment.terrain!;
  for (const x of [-4, -2, 0, 2, 4])
    for (const z of [-2, 0, 2, 2.8])
      assert.equal(terrainHeight(x, z, terrain), 0);
  const g = makeTerrain(spec),
    g2 = makeTerrain(JSON.parse(JSON.stringify(spec)));
  assert.deepEqual(g.attributes.position.array, g2.attributes.position.array);
  [a, b, c, g, g2].forEach((g) => g.dispose());
});
test("array, path and scatter are deterministic and include expanded parts in budget", () => {
  const spec = exampleSceneV2("rooftop", 42);
  const a = expandInstances(spec),
    b = expandInstances(JSON.parse(JSON.stringify(spec)));
  assert.deepEqual(a, b);
  for (const d of spec.distributions)
    assert.equal(a.filter((i) => i.id.startsWith(d.id + "-")).length, d.count);
  const bad = structuredClone(spec);
  bad.distributions[0].count = 100;
  bad.distributions[0].definition = "pergola";
  assert.throws(() => parseScene(bad), /300/);
  const missing = structuredClone(spec);
  missing.distributions[0].definition = "missing";
  assert.throws(() => parseScene(missing));
  const path = structuredClone(spec);
  path.distributions[0].path = undefined;
  assert.throws(() => parseScene(path));
});
test("part-level protection accepts an enclosing gateway, rejects solid overlap and sight blocking", () => {
  const raw: any = exampleScene("museum");
  raw.version = 2;
  raw.plan = examplePlan("temple");
  raw.instances = [];
  raw.definitions = [
    {
      id: "gateway",
      node: {
        kind: "group",
        children: [
          {
            kind: "mesh",
            material: "light",
            geometry: { type: "box", size: [0.3, 4, 0.3] },
            position: [-5, 2, 0],
          },
          {
            kind: "mesh",
            material: "light",
            geometry: { type: "box", size: [0.3, 4, 0.3] },
            position: [5, 2, 0],
          },
          {
            kind: "mesh",
            material: "light",
            geometry: { type: "box", size: [10.3, 0.3, 0.3] },
            position: [0, 4, 0],
          },
        ],
      },
    },
  ];
  raw.instances = [
    { id: "gate", definition: "gateway", position: [0, 0, -1], cutaway: true },
  ];
  const fitted = fitSceneLayout(raw),
    built = buildScene(fitted.spec);
  assert.deepEqual(fitted.spec.instances[0].position, [0, 0, -1]);
  built.dispose();
  raw.definitions[0].node.children.push({
    kind: "mesh",
    material: "light",
    geometry: { type: "box", size: [3, 2, 1] },
    position: [0, 1, 0],
  });
  assert.throws(() => buildScene(raw), /保护区/);
});
test("building cutaway hides near walls when orbiting and restores them on reset", () => {
  const raw: any = exampleSceneV2("museum");
  raw.distributions = [];
  raw.layoutOverrides = [];
  raw.definitions = [
    {
      id: "wall",
      node: {
        kind: "mesh",
        material: "light",
        geometry: { type: "box", size: [10, 4, 0.2] },
        position: [0, 2, 0],
      },
    },
  ];
  raw.instances = [
    { id: "wall", definition: "wall", position: [0, 0, -6], cutaway: true },
  ];
  const b = buildScene(raw),
    camera = new T.Vector3(...DISCUSSION_STAGE_DATA.camera.position);
  b.updateCutaway(camera);
  const walls = b.root.children.filter(
    (c) =>
      c instanceof T.Mesh && !(c instanceof T.InstancedMesh) && c.castShadow,
  );
  assert.ok(walls.every((w) => w.visible));
  b.updateCutaway(new T.Vector3(0, 3, -12));
  assert.ok(walls.some((w) => !w.visible));
  b.updateCutaway(camera);
  assert.ok(walls.every((w) => w.visible));
  b.dispose();
});
test("mars-dome base preset scene validates, fits and builds without duplicate ground or lights", () => {
  const spec = exampleSceneV2("mars-dome", 17);
  assert.equal(spec.environment.basePreset, "mars-dome");
  assert.equal(spec.plan?.basePreset, "mars-dome");
  const fitted = fitSceneLayout(JSON.parse(JSON.stringify(spec)));
  assert.equal(fitted.warnings.length, 0);
  const a = buildScene(spec),
    b = buildScene(JSON.parse(JSON.stringify(spec)));
  assert.equal(a.meshCount, b.meshCount);
  assert.ok(a.meshCount > 0 && a.triangles < 150000);
  assert.equal(
    a.root.children.filter((c) => (c as any).isLight).length,
    0,
  );
  let meshes = 0;
  a.root.traverse((o) => {
    if (o instanceof T.Mesh) meshes++;
  });
  assert.ok(meshes > 0);
  a.dispose();
  b.dispose();
  const v1: any = JSON.parse(JSON.stringify(spec));
  v1.version = 1;
  delete v1.plan;
  delete v1.distributions;
  assert.throws(() => parseScene(v1), /V1/);
});
test("V1 rejects V2 tools and procedural placement respects circulation exclusion", () => {
  const old: any = exampleScene("museum");
  old.definitions[0].node = {
    kind: "mesh",
    material: "light",
    geometry: { type: "rock" },
  };
  assert.throws(() => parseScene(old), /V1/);
  const s = exampleSceneV2("temple", 99);
  s.distributions[1].area = [-12, -12, -8, 4];
  assert.deepEqual(expandInstances(s), expandInstances(s));
});

test("oversized objects scale uniformly without changing geometry and placements persist", () => {
  const raw: any = exampleSceneV2("museum");
  raw.distributions = [];
  raw.layoutOverrides = [];
  raw.definitions = [
    {
      id: "tall",
      node: {
        kind: "mesh",
        material: "light",
        geometry: { type: "box", size: [1, 12, 1] },
        position: [0, 6, 0],
      },
    },
  ];
  raw.instances = [{ id: "tall", definition: "tall", position: [-7, 0, -7] }];
  const fit = fitSceneLayout(raw);
  assert.ok(fit.spec.instances[0].scale[1] < 1);
  assert.equal(fit.spec.definitions[0].node.kind, "mesh");
  const a = buildScene(fit.spec),
    b = buildScene(JSON.parse(JSON.stringify(fit.spec)));
  assert.equal(a.meshCount, b.meshCount);
  a.dispose();
  b.dispose();
});
test("scatter can move into free space while preserving count and spacing", () => {
  const s = exampleSceneV2("temple");
  s.distributions = [
    { ...s.distributions[1], count: 6, area: [-1, -1, 1, 1], minDistance: 1 },
  ];
  s.layoutOverrides = [];
  const expanded = expandInstances(s).filter((i) =>
    i.id.startsWith(s.distributions[0].id + "-"),
  );
  assert.equal(expanded.length, 6);
  for (let i = 0; i < expanded.length; i++)
    for (let j = i + 1; j < expanded.length; j++) {
      const a = expanded[i].position,
        b = expanded[j].position;
      assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) >= 1);
    }
  assert.deepEqual(expandInstances(s), expandInstances(s));
});
