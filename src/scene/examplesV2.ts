import { parseScene, planSchema, type ScenePlan, type SceneSpec } from "./spec";
import { exampleScene } from "./examples";
import { fitSceneLayout } from "./builder";
export type ExampleKind =
  | "mars"
  | "mars-dome"
  | "museum"
  | "garden"
  | "temple"
  | "treehouse"
  | "underwater"
  | "rooftop";
export function examplePlan(kind: ExampleKind): ScenePlan {
  return planSchema.parse({
    version: 1,
    title: {
      mars: "火星科研基地",
      "mars-dome": "火星科研穹顶扩展",
      museum: "博物馆",
      garden: "生态庭院",
      temple: "山间寺庙",
      treehouse: "雨林树屋",
      underwater: "海底研究中心",
      rooftop: "未来城市天台",
    }[kind],
    ...(kind === "mars-dome" ? { basePreset: "mars-dome" as const } : {}),
    spaceType:
      kind === "museum"
        ? "indoor"
        : kind === "temple" || kind === "treehouse"
          ? "semiOpen"
          : "outdoor",
    concept: "以开放讨论区为中心，背景建筑与两侧设施形成不同空间层次。",
    landmarks: ["主题建筑", "交流设施"],
    zones: [
      {
        id: "back",
        layer: "background",
        purpose: "主体建筑",
        center: [-2, -8],
        size: [14, 6],
      },
      {
        id: "side",
        layer: "middle",
        purpose: "设备与景观",
        center: [7, -2],
        size: [4, 6],
      },
      {
        id: "front",
        layer: "foreground",
        purpose: "低矮地面点缀",
        center: [-7, 5],
        size: [4, 3],
      },
    ],
    circulation: [
      {
        points: [
          [-5, 0, 5],
          [-5, 0, -5],
        ],
        width: 1,
      },
    ],
    relationships: ["背景主体与侧边设施保持非对称关系，中央讨论区开放。"],
    palette: ["#e3d5bd", "#76978c", "#384d55"],
    lightDirection: [-4, 9, 5],
  });
}
const mesh = (
  type: string,
  material: string,
  geometry: any = {},
  position = [0, 0, 0],
  rotation = [0, 0, 0],
) => ({
  kind: "mesh",
  material,
  geometry: { type, ...geometry },
  position,
  rotation,
});
const group = (...children: any[]) => ({ kind: "group", children });
export function exampleSceneV2(kind: ExampleKind, seed = 1): SceneSpec {
  if (kind === "mars-dome") {
    const plan = examplePlan("mars-dome");
    const base: any = {
      version: 2,
      title: plan.title,
      summary: "离线V2示例：以火星科研穹顶为基底，生成穹顶外的科研扩展设施。",
      seed,
      plan,
      environment: {
        sky: "#dfb493",
        ground: "#8d5335",
        groundSize: [32, 32],
        basePreset: "mars-dome",
      },
      materials: [
        { id: "frame", color: "#e6dccd", roughness: 0.4, metalness: 0.25 },
        { id: "panel", color: "#2f3f52", roughness: 0.35, metalness: 0.45 },
        { id: "accent", color: "#e2a060", roughness: 0.6, metalness: 0.1 },
        { id: "stone", color: "#8f5a41", roughness: 0.95, metalness: 0 },
        { id: "glow", color: "#ffe1ad", emissive: "#8a5e20" },
      ],
      lighting: {
        ambient: 2,
        sunColor: "#ffe0b8",
        sunIntensity: 2.8,
        sunPosition: [-4, 9, 5],
        points: [],
      },
      definitions: [],
      instances: [],
      distributions: [],
    };
    const def = (id: string, node: any) => base.definitions.push({ id, node });
    const add = (
      id: string,
      definition: string,
      position: number[],
      rotation = [0, 0, 0],
      scale = [1, 1, 1],
      cutaway = false,
    ) =>
      base.instances.push({
        id,
        definition,
        position,
        rotation,
        scale,
        role: "environment",
        cutaway,
      });
    def(
      "solar-bank",
      group(
        mesh("box", "frame", { size: [10, 0.12, 0.9] }, [0, 1.2, 0]),
        ...[-3.6, 0, 3.6].flatMap((x) => [
          mesh("box", "panel", { size: [3.2, 0.08, 2], }, [x, 1.45, -0.2], [-0.45, 0, 0]),
          mesh("cylinder", "frame", { radius: 0.08, topRadius: 0.08, height: 1.2 }, [x, 0.6, 0]),
        ]),
      ),
    );
    add("solar-bank", "solar-bank", [-11, 0, -14], [0, 12, 0], [1, 1, 1], true);
    def(
      "beacon",
      group(
        mesh("cylinder", "frame", { radius: 0.3, topRadius: 0.16, height: 5.6 }, [0, 2.8, 0]),
        mesh("torus", "accent", { radius: 1.2, tube: 0.07 }, [0, 4.4, 0], [90, 0, 0]),
        mesh("sphere", "glow", { radius: 0.24 }, [0, 5.7, 0]),
      ),
    );
    add("beacon", "beacon", [11, 0, -13], [0, 0, 0], [1, 1, 1], true);
    def(
      "rover-bay",
      group(
        mesh("roundedBox", "frame", { size: [4.2, 2.2, 2.6], bevel: 0.22 }, [0, 1.35, 0]),
        mesh("roundedBox", "panel", { size: [1.8, 1.1, 0.15], bevel: 0.08 }, [0, 1.5, 1.32]),
        ...[-1.5, 1.5].map((x) =>
          mesh("cylinder", "stone", { radius: 0.22, topRadius: 0.18, height: 0.5 }, [x, 0.25, 0]),
        ),
      ),
    );
    add("rover-bay", "rover-bay", [0, 0, -18], [0, 0, 0], [1, 1, 1], true);
    def(
      "pad-rock",
      mesh("rock", "stone", { radius: 0.09, irregularity: 0.35, seed }, [0, 0.05, 0]),
    );
    base.distributions.push({
      id: "pad-rocks",
      definition: "pad-rock",
      type: "scatter",
      count: 8,
      area: [-20, -15, -14, -8],
      scaleRange: [0.8, 1.25],
      minDistance: 1.1,
      seed,
    });
    return fitSceneLayout(parseScene(base)).spec;
  }
  if (kind === "mars" || kind === "museum" || kind === "garden") {
    const raw: any = structuredClone(exampleScene(kind, seed));
    raw.version = 2;
    raw.plan = examplePlan(kind);
    if (kind !== "museum")
      raw.environment.terrain = {
        amplitude: kind === "mars" ? 0.55 : 0.25,
        seed,
        features: [
          {
            type: kind === "mars" ? "crater" : "hill",
            center: [-9, -8],
            radius: 3,
            height: 1.2,
          },
        ],
      };
    raw.definitions.push({
      id: "seed-rock",
      node: mesh(
        "rock",
        "stone",
        { radius: 0.35, seed, irregularity: 0.4 },
        [0, 0.35, 0],
      ),
    });
    raw.distributions = [
      {
        id: "landscape-rocks",
        definition: "seed-rock",
        type: "scatter",
        count: 8,
        area: [-12, -12, -7, -5],
        scaleRange: [0.5, 1.4],
        minDistance: 0.6,
        seed,
      },
    ];
    raw.instances.forEach((i: any) => {
      i.cutaway = true;
    });
    return fitSceneLayout(raw).spec;
  }
  const plan = examplePlan(kind);
  const base: any = {
    version: 2,
    title: plan.title,
    summary: "离线V2示例，以挤出、旋转成型、曲线、地形及分布工具组合构建。",
    seed,
    plan,
    environment: {
      sky:
        kind === "underwater"
          ? "#32677b"
          : kind === "treehouse"
            ? "#c8dec7"
            : "#e2d9d1",
      ground:
        kind === "underwater"
          ? "#779e9d"
          : kind === "treehouse"
            ? "#8f9f72"
            : "#c7c1af",
      groundSize: [28, 28],
      ...(kind === "treehouse" || kind === "underwater"
        ? {
            terrain: {
              amplitude: 0.3,
              seed,
              features: [
                { type: "hill", center: [-9, -8], radius: 4, height: 1 },
              ],
            },
          }
        : {}),
    },
    materials: [
      { id: "light", color: "#e7dbbc" },
      {
        id: "accent",
        color: kind === "temple" ? "#9c5148" : "#86bcb8",
      },
      { id: "dark", color: "#3e5657" },
      { id: "wood", color: "#986d49" },
      { id: "leaf", color: "#55835a" },
      { id: "glow", color: "#e4d299", emissive: "#735e24" },
    ],
    lighting: {
      ambient: 2,
      sunIntensity: 2.8,
      sunColor: "#fff0d5",
      sunPosition: plan.lightDirection,
      points: [],
    },
    definitions: [],
    instances: [],
    distributions: [],
  };
  const def = (id: string, node: any) => base.definitions.push({ id, node });
  const add = (
    id: string,
    definition: string,
    position: number[],
    rotation = [0, 0, 0],
    scale = [1, 1, 1],
    cutaway = false,
  ) =>
    base.instances.push({ id, definition, position, rotation, scale, cutaway });
  def(
    "lamp",
    group(
      mesh(
        "cylinder",
        "dark",
        { radius: 0.06, topRadius: 0.06, height: 2 },
        [0, 1, 0],
      ),
      mesh(
        "lathe",
        "glow",
        {
          profile: [
            [0.1, 0],
            [0.35, 0.15],
            [0.25, 0.35],
            [0.05, 0.4],
          ],
        },
        [0, 2, 0],
      ),
    ),
  );
  base.distributions.push({
    id: "side-lights",
    definition: "lamp",
    type: "path",
    count: 4,
    path: [
      [7, 0, 4],
      [7, 0, -7],
    ],
    seed,
  });
  def(
    "rock",
    mesh("rock", "wood", { radius: 0.4, irregularity: 0.4, seed }, [0, 0.4, 0]),
  );
  base.distributions.push({
    id: "rocks",
    definition: "rock",
    type: "scatter",
    count: 7,
    area: [-12, -12, -8, 4],
    scaleRange: [0.5, 1.3],
    minDistance: 0.8,
    seed,
  });
  def("path", mesh("box", "light", { size: [1.2, 0.08, 2] }, [0, 0.04, 0]));
  base.distributions.push({
    id: "paving",
    definition: "path",
    type: "array",
    count: 5,
    start: [-5.8, 0, 3],
    step: [0, 0, -2.1],
  });
  if (kind === "temple") {
    def(
      "hall",
      group(
        mesh("box", "light", { size: [5.5, 0.3, 3.2] }, [0, 0.15, 0]),
        ...[-2.3, 2.3].flatMap((x) =>
          [-1.1, 1.1].map((z) =>
            mesh(
              "cylinder",
              "accent",
              { radius: 0.15, topRadius: 0.15, height: 3 },
              [x, 1.8, z],
            ),
          ),
        ),
        mesh("box", "accent", { size: [4.8, 2.5, 0.15] }, [0, 1.7, -1.3]),
        mesh(
          "extrude",
          "dark",
          {
            profile: [
              [-3.6, 0],
              [-2.5, 0.3],
              [-1.2, 0.7],
              [0, 1.4],
              [1.2, 0.7],
              [2.5, 0.3],
              [3.6, 0],
              [2.8, -0.15],
              [-2.8, -0.15],
            ],
            depth: 4.2,
          },
          [0, 3.4, 0],
        ),
      ),
    );
    add("main-hall", "hall", [-1, 0, -8], [0, 8, 0], [1, 1, 1], true);
    def(
      "gate",
      group(
        mesh("box", "accent", { size: [0.35, 3, 0.35] }, [-1.6, 1.5, 0]),
        mesh("box", "accent", { size: [0.35, 3, 0.35] }, [1.6, 1.5, 0]),
        mesh(
          "roundedBox",
          "dark",
          { size: [4.2, 0.45, 1], bevel: 0.15 },
          [0, 3, 0],
        ),
      ),
    );
    add("side-gate", "gate", [-8, 0, -2], [0, 90, 0], [1, 1, 1], true);
    def(
      "vase",
      mesh("lathe", "light", {
        profile: [
          [0.2, 0],
          [0.45, 0.3],
          [0.5, 0.8],
          [0.25, 1.2],
          [0.3, 1.4],
        ],
      }),
    );
    add("vase", "vase", [5.5, 0, -5]);
  } else if (kind === "treehouse") {
    def(
      "tree",
      group(
        mesh(
          "cylinder",
          "wood",
          { radius: 0.3, topRadius: 0.18, height: 5 },
          [0, 2.5, 0],
        ),
        mesh("sphere", "leaf", { radius: 1.5 }, [0, 5, 0]),
        mesh("sphere", "leaf", { radius: 1 }, [1, 4.5, 0.4]),
      ),
    );
    base.distributions.push({
      id: "forest",
      definition: "tree",
      type: "scatter",
      count: 7,
      area: [-11, -12, 10, -6],
      minDistance: 2.6,
      scaleRange: [0.65, 1.05],
      seed,
    });
    def(
      "house",
      group(
        mesh(
          "roundedBox",
          "wood",
          { size: [4.8, 0.3, 3.5], bevel: 0.1 },
          [0, 2, 0],
        ),
        mesh("box", "light", { size: [3.3, 2.3, 2.5] }, [0, 3.25, -0.1]),
        mesh(
          "extrude",
          "leaf",
          {
            profile: [
              [-2.5, 0],
              [0, 1.8],
              [2.5, 0],
            ],
            depth: 3.4,
          },
          [0, 4.4, 0],
        ),
        mesh("box", "dark", { size: [0.8, 1.5, 0.1] }, [0.7, 2.9, 1.2]),
      ),
    );
    add("treehouse", "house", [-3, 0, -7], [0, 12, 0], [1, 1, 1], true);
    def(
      "walkway",
      group(
        mesh("box", "wood", { size: [1.3, 0.15, 4] }, [0, 1, 0]),
        mesh("tube", "wood", {
          radius: 0.06,
          path: [
            [-0.65, 1.5, -2],
            [-0.65, 1.7, 0],
            [-0.65, 1.5, 2],
          ],
        }),
        mesh("tube", "wood", {
          radius: 0.06,
          path: [
            [0.65, 1.5, -2],
            [0.65, 1.7, 0],
            [0.65, 1.5, 2],
          ],
        }),
      ),
    );
    add("walkway", "walkway", [6, 0, -4]);
  } else if (kind === "underwater") {
    def(
      "station",
      group(
        mesh(
          "cylinder",
          "light",
          { radius: 1.8, topRadius: 1.8, height: 5 },
          [0, 2.2, 0],
          [0, 0, 90],
        ),
        mesh(
          "torus",
          "accent",
          { radius: 1.75, tube: 0.15 },
          [-2.4, 2.2, 0],
          [0, 90, 0],
        ),
        mesh(
          "sphere",
          "accent",
          { radius: 1.35, thetaLength: 90 },
          [2.4, 2.2, 0],
          [0, 0, -90],
        ),
        mesh("torus", "dark", { radius: 0.55, tube: 0.1 }, [0.5, 2.2, 1.76]),
      ),
    );
    add("station", "station", [-2, 0, -8], [0, 10, 0], [1, 1, 1], true);
    def(
      "pipe",
      mesh("tube", "accent", {
        radius: 0.28,
        path: [
          [0, 0.3, 0],
          [0, 2, 0],
          [0, 3.5, -1],
          [0, 3.5, -4],
          [0, 2, -5],
        ],
      }),
    );
    add("pipe", "pipe", [6, 0, -3]);
    def(
      "coral",
      group(
        mesh("tube", "accent", {
          radius: 0.12,
          path: [
            [0, 0, 0],
            [0, 0.8, 0],
            [0.4, 1.4, 0.1],
          ],
        }),
        mesh("tube", "glow", {
          radius: 0.1,
          path: [
            [0, 0.6, 0],
            [-0.4, 1, 0],
            [-0.5, 1.3, 0],
          ],
        }),
      ),
    );
    base.distributions.push({
      id: "corals",
      definition: "coral",
      type: "scatter",
      count: 12,
      area: [8, -10, 12, 3],
      minDistance: 0.8,
      scaleRange: [0.6, 1.4],
      seed,
    });
  } else {
    def(
      "tower",
      group(
        mesh(
          "roundedBox",
          "dark",
          { size: [2.5, 6, 2.2], bevel: 0.2 },
          [0, 3, 0],
        ),
        mesh("box", "accent", { size: [0.4, 5.5, 0.06] }, [0.5, 3, 1.12]),
        mesh("cone", "light", { radius: 1.3, height: 1 }, [0, 6.5, 0]),
      ),
    );
    base.distributions.push({
      id: "skyline",
      definition: "tower",
      type: "array",
      count: 5,
      start: [-9, 0, -10],
      step: [4.3, 0, 0],
      scaleRange: [0.6, 1.1],
      seed,
      cutaway: true,
    });
    def(
      "pergola",
      group(
        ...[-1.5, 1.5].flatMap((x) =>
          [-1, 1].map((z) =>
            mesh("box", "light", { size: [0.15, 2.7, 0.15] }, [x, 1.35, z]),
          ),
        ),
        mesh(
          "extrude",
          "accent",
          {
            profile: [
              [-2, 0],
              [-1.2, 0.4],
              [1.2, 0.4],
              [2, 0],
            ],
            depth: 3,
          },
          [0, 2.7, 0],
        ),
      ),
    );
    add("pergola", "pergola", [7, 0, -3], [0, 12, 0], [1, 1, 1], true);
    def(
      "planter",
      group(
        mesh(
          "roundedBox",
          "light",
          { size: [2, 0.55, 0.7], bevel: 0.15 },
          [0, 0.275, 0],
        ),
        mesh("sphere", "leaf", { radius: 0.55 }, [0, 0.7, 0]),
      ),
    );
    add("planter", "planter", [-7, 0, 0]);
  }
  return fitSceneLayout(parseScene(base)).spec;
}
