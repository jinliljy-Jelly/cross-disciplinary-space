import { parseScene, type SceneSpec } from "./spec";
const mesh = (
  type: string,
  material: string,
  geometry: any = {},
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
) => ({
  kind: "mesh",
  geometry: { type, ...geometry },
  material,
  position,
  rotation,
  scale,
});
const group = (...children: any[]) => ({ kind: "group", children });
export function exampleScene(
  kind: "mars" | "museum" | "garden",
  seed = 1,
): SceneSpec {
  const base: any = {
    version: 1,
    title:
      kind === "mars"
        ? "火星探索基地"
        : kind === "museum"
          ? "未来博物馆"
          : "生态交流庭院",
    summary: "离线示例，由通用几何体组合构建；可旋转查看空间与物体结构。",
    seed,
    environment: {
      sky:
        kind === "mars" ? "#503a46" : kind === "garden" ? "#dcebe4" : "#e8e4dd",
      ground:
        kind === "mars" ? "#b57659" : kind === "garden" ? "#bbc8ad" : "#d5c9bb",
      groundSize: [28, 28],
    },
    materials: [
      { id: "light", color: "#ede4d5" },
      { id: "accent", color: kind === "garden" ? "#759d71" : "#b28d60" },
      { id: "dark", color: "#374653" },
      { id: "leaf", color: "#648668" },
      { id: "glow", color: "#f5e1b2", emissive: "#ac8b44" },
      { id: "stone", color: "#a57661" },
    ],
    lighting: {
      sunColor: "#fff2df",
      sunIntensity: 2.6,
      ambient: 2.2,
      sunPosition: [-4, 9, 5],
      points: [],
    },
    definitions: [],
    instances: [],
  };
  const def = (id: string, node: any) => base.definitions.push({ id, node });
  const add = (
    id: string,
    definition: string,
    position: number[],
    scale = [1, 1, 1],
    rotation = [0, 0, 0],
    role = "environment",
  ) => base.instances.push({ id, definition, position, scale, rotation, role });
  def(
    "lamp",
    group(
      mesh(
        "cylinder",
        "dark",
        { radius: 0.06, topRadius: 0.06, height: 2.6 },
        [0, 1.3, 0],
      ),
      mesh("cone", "accent", { radius: 0.38, height: 0.28 }, [0, 2.62, 0]),
      mesh("sphere", "glow", { radius: 0.16 }, [0, 2.48, 0]),
    ),
  );
  if (kind === "mars") {
    def(
      "habitat",
      group(
        mesh("sphere", "light", { radius: 1.6, thetaLength: 90 }, [0, 0, 0]),
        mesh("box", "dark", { size: [0.6, 1, 0.15] }, [0, 0.5, 1.5]),
        mesh("torus", "accent", { radius: 0.35, tube: 0.07 }, [0.8, 0.6, 1.3]),
      ),
    );
    def(
      "rock",
      mesh(
        "polyhedron",
        "stone",
        { radius: 0.38 },
        [0, 0.45, 0],
        [20, 30, 15],
        [1, 0.6, 1],
      ),
    );
    const parts = [
      mesh("box", "light", { size: [0.7, 0.25, 1] }, [0, 0.35, 0]),
      mesh("box", "dark", { size: [1, 0.04, 0.55] }, [0, 0.5, -0.1]),
      mesh(
        "cylinder",
        "accent",
        { radius: 0.025, topRadius: 0.025, height: 0.55 },
        [0, 0.78, 0.3],
      ),
      mesh("box", "dark", { size: [0.25, 0.12, 0.14] }, [0, 1.08, 0.3]),
    ];
    for (const x of [-0.4, 0.4])
      for (const z of [-0.35, 0, 0.35])
        parts.push(
          mesh(
            "cylinder",
            "dark",
            { radius: 0.14, topRadius: 0.14, height: 0.12 },
            [x, 0.14, z],
            [0, 0, 90],
          ),
        );
    def("vehicle", group(...parts));
    add("dome-left", "habitat", [-5, 0, -4]);
    add("dome-right", "habitat", [4, 0, -6], [1.3, 1.1, 1.1]);
    add("table-vehicle", "vehicle", [0, 0, 0], [1, 1, 1], [0, 0, 0], "core");
    for (let i = 0; i < 12; i++)
      add(
        "rock-" + i,
        "rock",
        [Math.sin(i * 2.4) * 6, 0.02, -5 - Math.abs(Math.cos(i)) * 4],
        [0.7 + (i % 3) * 0.3, 1, 0.8 + (i % 2) * 0.4],
      );
  } else if (kind === "museum") {
    def(
      "wall",
      group(
        mesh("box", "light", { size: [2.4, 3.4, 0.18] }, [0, 1.7, 0]),
        mesh("box", "accent", { size: [1.7, 1.5, 0.09] }, [0, 1.9, 0.14]),
        mesh("torus", "light", { radius: 0.38, tube: 0.08 }, [0, 1.9, 0.24]),
      ),
    );
    def(
      "plinth",
      group(
        mesh("box", "light", { size: [1, 1, 0.9] }, [0, 0.5, 0]),
        mesh(
          "torus",
          "accent",
          { radius: 0.35, tube: 0.12 },
          [0, 1.5, 0],
          [25, 20, 0],
        ),
      ),
    );
    def(
      "exhibit",
      group(
        mesh("box", "light", { size: [1, 0.15, 1] }, [0, 0.1, 0]),
        mesh(
          "torus",
          "accent",
          { radius: 0.5, tube: 0.12 },
          [0, 0.65, 0],
          [20, 15, 0],
        ),
        mesh("sphere", "dark", { radius: 0.2 }, [0, 0.7, 0]),
      ),
    );
    for (const x of [-5.5, -2.7, 0, 2.7, 5.5])
      add("wall-" + x, "wall", [x, 0, -5.8]);
    for (const x of [-5.4, 5.4]) add("pedestal-" + x, "plinth", [x, 0, -2.5]);
    add("central-exhibit", "exhibit", [0, 0, 0], [1, 1, 1], [0, 0, 0], "core");
  } else {
    def(
      "tree",
      group(
        mesh(
          "cylinder",
          "accent",
          { radius: 0.1, topRadius: 0.07, height: 1.8 },
          [0, 0.9, 0],
        ),
        mesh(
          "polyhedron",
          "leaf",
          { radius: 0.9 },
          [0, 2, 0],
          [0, 15, 0],
          [1, 1.2, 1],
        ),
      ),
    );
    def(
      "bench",
      group(
        mesh("box", "accent", { size: [1.8, 0.15, 0.65] }, [0, 0.55, 0]),
        mesh("box", "light", { size: [0.12, 0.5, 0.55] }, [-0.7, 0.25, 0]),
        mesh("box", "light", { size: [0.12, 0.5, 0.55] }, [0.7, 0.25, 0]),
      ),
    );
    def(
      "pergola",
      group(
        ...[-1.5, 1.5].flatMap((x) =>
          [-0.7, 0.7].map((z) =>
            mesh("box", "accent", { size: [0.12, 2.8, 0.12] }, [x, 1.4, z]),
          ),
        ),
        ...[-1.5, -0.9, -0.3, 0.3, 0.9, 1.5].map((x) =>
          mesh("box", "accent", { size: [0.12, 0.12, 1.8] }, [x, 2.85, 0]),
        ),
      ),
    );
    def(
      "garden-model",
      group(
        mesh(
          "cylinder",
          "light",
          { radius: 0.55, topRadius: 0.55, height: 0.1 },
          [0, 0.05, 0],
        ),
        mesh("polyhedron", "leaf", { radius: 0.35 }, [0, 0.45, 0]),
      ),
    );
    for (let i = 0; i < 6; i++)
      add(
        "tree-" + i,
        "tree",
        [(i % 2 ? 1 : -1) * (6 + (i % 3) * 0.6), 0, -4 - Math.floor(i / 2) * 2],
        [1, 1 + (i % 2) * 0.2, 1],
      );
    add("pergola", "pergola", [0, 0, -6]);
    add("bench-left", "bench", [-5, 0, 0.3]);
    add("bench-right", "bench", [5, 0, 0.3]);
    add(
      "garden-center",
      "garden-model",
      [0, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
      "core",
    );
  }
  add("lamp-left", "lamp", [-5.3, 0, 2.4]);
  add("lamp-right", "lamp", [5.3, 0, 2.4]);
  return parseScene(base);
}
