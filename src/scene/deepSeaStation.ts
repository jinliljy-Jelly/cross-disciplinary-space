import { fitSceneLayout } from "./builder";
import { planSchema, type GeometrySpec, type SceneSpec } from "./spec";

// 离线样板只提供方案和道具，环境、建筑及布局与在线生成走同一套构建流程。
type V = [number, number, number];
function part(
  material: string,
  geometry: Partial<GeometrySpec> & Pick<GeometrySpec, "type">,
  position: V,
  rotation: V = [0, 0, 0],
  scale: V = [1, 1, 1],
) {
  return { kind: "mesh", material, geometry, position, rotation, scale };
}
const box = (m: string, size: V, p: V, bevel = 0) =>
  part(m, bevel ? { type: "roundedBox", size, bevel } : { type: "box", size }, p);
const cylinder = (m: string, r: number, h: number, p: V, rot: V = [0, 0, 0]) =>
  part(m, { type: "cylinder", radius: r, topRadius: r, height: h }, p, rot);
const ring = (m: string, r: number, tube: number, p: V, rot: V = [0, 0, 0]) =>
  part(m, { type: "torus", radius: r, tube }, p, rot);
const pipe = (m: string, r: number, path: V[]) => part(m, { type: "tube", radius: r, path }, [0, 0, 0]);
const model = (id: string, ...children: ReturnType<typeof part>[]) => ({
  id,
  node: { kind: "group", children },
});
const place = (id: string, definition: string, x: number, z: number, yaw = 0, exterior = false) => ({
  id,
  definition,
  position: [x, 0, z],
  rotation: [0, yaw, 0],
  cutaway: true,
  exterior,
});
const sides = [-1, 1];

const title = "深蓝穹境 · 海底观测站";
const sky = "#288bb3",
  ground = "#245361";

export function deepSeaPlan() {
  return planSchema.parse({
    version: 1,
    title,
    spaceType: "indoor",
    concept: "在透光观测舱内讨论深海长期驻留，保持对外部生态与远端实验舱的视线。",
    world: { landscape: "seabed", radius: 285, relief: 0.86 },
    architecture: {
      kind: "dome",
      radius: 15.7,
      height: 12,
      bays: 20,
      curvature: 0.94,
      frame: "#d9e8ed",
      accent: "#45dfff",
      glass: "#80d5ee",
      glazing: true,
      opacity: 0.105,
      deck: "#577485",
    },
    atmosphere: {
      sky,
      ground,
      horizon: "#084263",
      fogDensity: 0.015,
      particles: "plankton",
      exposure: 1.14,
    },
    lightDirection: [-4, 9, 5],
    landmarks: ["全景观测舱", "双体实验舱", "无人采样潜航器"],
    zones: [
      { id: "research", layer: "middle", purpose: "监测台", center: [-6, -3], size: [3, 5] },
      { id: "view", layer: "background", purpose: "观测窗", center: [0, -11], size: [12, 3] },
      { id: "access", layer: "foreground", purpose: "环形通道", center: [0, 6], size: [10, 2] },
    ],
    circulation: [
      {
        points: [
          [-4, 0, 5],
          [4, 0, 5],
        ],
        width: 1.4,
      },
    ],
    relationships: ["中央讨论桌通往两侧科研席位"],
    palette: ["#d9e8ed", "#123e59", "#45dfff", "#ffaf51"],
  });
}

export function deepSeaStation(seed: number): SceneSpec {
  return fitSceneLayout({
    version: 2,
    seed,
    title,
    summary:
      "环形观测舱以连续白色肋架支撑玻璃穹顶。沿桌面潜航器向外望去，监测台、采样舱、珊瑚与海底山脊依次展开。",
    plan: deepSeaPlan(),
    environment: { sky, ground, groundSize: [32, 32] },
    lighting: {
      ambient: 1.85,
      sunColor: "#d9f5ff",
      sunIntensity: 2.65,
      sunPosition: [-4, 9, 5],
      points: sides.map((s) => ({
        position: [s * 4, 3, -2],
        color: "#65dfff",
        intensity: 8,
        distance: 10,
      })),
    },
    materials: [
      { id: "ivory", color: "#e2eff0", finish: "metal" },
      { id: "rail", color: "#39607a", finish: "metal" },
      { id: "ink", color: "#112d43", roughness: 0.34 },
      { id: "screen", color: "#082238", emissive: "#053049", roughness: 0.2 },
      { id: "beam", color: "#4ee4ff", finish: "glow" },
      { id: "green", color: "#70ffb6", finish: "glow" },
      { id: "gold", color: "#ffa62b", metalness: 0.25, roughness: 0.25 },
      { id: "light", color: "#fff1ae", finish: "glow" },
      { id: "port", color: "#69def9", finish: "glass", opacity: 0.42, ior: 1.46 },
    ],
    definitions: [
      model(
        "sub",
        box("gold", [1.6, 0.78, 0.95], [0, 0.74, 0], 0.26),
        box("ink", [1.24, 0.17, 1.04], [0, 0.48, 0], 0.05),
        cylinder("ink", 0.3, 0.17, [0, 0.79, 0.5], [90, 0, 0]),
        ring("ivory", 0.31, 0.05, [0, 0.79, 0.6]),
        part("port", { type: "sphere", radius: 0.27, thetaLength: 90 }, [0, 0.79, 0.59], [90, 0, 0]),
        cylinder("screen", 0.17, 0.14, [0, 0.79, 0.6], [90, 0, 0]),
        cylinder("rail", 0.043, 0.37, [0.47, 1.22, -0.1]),
        part("light", { type: "sphere", radius: 0.075 }, [0.47, 1.42, -0.1]),
        ...sides.flatMap((s) => [
          box("rail", [0.55, 0.14, 0.32], [s * 0.9, 0.69, 0]),
          cylinder("rail", 0.24, 0.61, [s * 1.08, 0.7, 0], [90, 0, 0]),
          cylinder("ink", 0.2, 0.04, [s * 1.08, 0.7, 0.31], [90, 0, 0]),
          ring("gold", 0.225, 0.04, [s * 1.08, 0.7, 0.31]),
          ...[0, 60, 120].map((angle) =>
            part(
              "ivory",
              { type: "box", size: [0.34, 0.032, 0.025] },
              [s * 1.08, 0.7, 0.35],
              [0, 0, angle],
            ),
          ),
          cylinder("light", 0.09, 0.08, [s * 0.57, 0.84, 0.47], [90, 0, 0]),
          pipe("ivory", 0.055, [
            [s * 0.48, 0.4, -0.4],
            [s * 0.48, 0.06, -0.42],
            [s * 0.48, 0.06, 0.45],
            [s * 0.48, 0.39, 0.52],
          ]),
        ]),
      ),
      model(
        "console",
        box("rail", [2.48, 0.17, 0.85], [0, 0.09, 0], 0.06),
        box("ivory", [2.26, 1.05, 0.69], [0, 0.63, 0], 0.09),
        box("ink", [2, 0.39, 0.04], [0, 0.56, 0.35]),
        box("beam", [1.76, 0.034, 0.02], [0, 0.55, 0.38]),
        box("ivory", [2.72, 0.14, 1.03], [0, 1.22, 0.045], 0.06),
        box("ink", [2.4, 1.25, 0.15], [0, 1.99, -0.27], 0.07),
        box("screen", [2.23, 1.11, 0.04], [0, 1.99, -0.18]),
        ...[0.41, 0.29, 0.17].map((r) => ring("beam", r, 0.013, [-0.54, 2, -0.145])),
        ...[0.13, 0.33, 0.54, 0.38, 0.66, 0.46].map((h, i) =>
          box(i === 4 ? "gold" : "green", [0.09, h, 0.025], [0.14 + i * 0.16, 1.68 + h * 0.5, -0.14]),
        ),
        box("beam", [0.9, 0.022, 0.02], [0.54, 1.59, -0.14]),
        box("rail", [1.4, 0.06, 0.42], [0, 1.33, 0.21], 0.025),
      ),
      model(
        "rack",
        box("ink", [1.45, 2.94, 0.92], [0, 1.47, 0], 0.12),
        ...[0.44, 1.06, 1.68, 2.3].flatMap((y) => [
          box("ivory", [1.24, 0.5, 0.18], [0, y, 0.49], 0.035),
          box("rail", [0.7, 0.1, 0.04], [-0.14, y, 0.6]),
          box("green", [0.11, 0.05, 0.04], [0.45, y, 0.61]),
        ]),
      ),
      model(
        "habitat",
        cylinder("ivory", 2.16, 6.4, [0, 3.55, 0], [0, 0, 90]),
        box("rail", [5.7, 0.5, 4], [0, 1.4, 0]),
        box("screen", [5.4, 0.98, 0.23], [0, 3.6, 2.09], 0.09),
        box("beam", [5.1, 0.07, 0.07], [0, 3.12, 2.22]),
        ...sides.flatMap((s) => [
          ring("rail", 2.2, 0.2, [s * 2.9, 3.55, 0], [0, 90, 0]),
          ring("beam", 2.18, 0.055, [s * 2.5, 3.55, 0], [0, 90, 0]),
          cylinder("rail", 0.34, 2, [s * 2.2, 1, 0.82]),
          cylinder("rail", 0.34, 2, [s * 2.2, 1, -0.82]),
          part(
            "rail",
            { type: "sphere", radius: 2.06, thetaLength: 90 },
            [s * 3.2, 3.55, 0],
            [0, 0, -90 * s],
          ),
        ]),
      ),
      model(
        "link",
        cylinder("rail", 0.78, 15, [0, 3.55, 0], [0, 0, 90]),
        ...[-6, -3, 0, 3, 6].map((x) => ring("beam", 0.8, 0.075, [x, 3.55, 0], [0, 90, 0])),
        ...sides.map((s) => cylinder("rail", 0.22, 3.3, [s * 4.5, 1.65, 0])),
      ),
    ],
    instances: [
      { id: "vehicle", definition: "sub", role: "core" },
      ...sides.flatMap((s) => [
        place("console-" + s, "console", s * 5.9, -4.1, -s * 24),
        place("rack-" + s, "rack", s * 8.5, -4.7, -s * 35),
        place("rear-" + s, "console", s * 7.2, 7.4, -s * 124),
        place("lab-" + s, "habitat", s * 11.8, -28, 0, true),
      ]),
      place("corridor", "link", 0, -28, 0, true),
      place("outpost", "habitat", 30, 13, -105, true),
      place("rear-lab", "habitat", -18, 32, 145, true),
    ],
  }).spec;
}
