import { z } from "zod";
const num = z.number().finite();
export const vector = z.tuple([
  num.min(-40).max(40),
  num.min(-40).max(40),
  num.min(-40).max(40),
]);
const positive = z.tuple([
  num.min(0.01).max(32),
  num.min(0.01).max(32),
  num.min(0.01).max(32),
]);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const angles = z
  .tuple([
    num.min(-360).max(360),
    num.min(-360).max(360),
    num.min(-360).max(360),
  ])
  .default([0, 0, 0]);
const nodeTransform = {
  position: vector.default([0, 0, 0]),
  rotation: angles,
  scale: positive.default([1, 1, 1]),
};
export const geometrySchema = z
  .object({
    type: z.enum([
      "box",
      "sphere",
      "cylinder",
      "cone",
      "torus",
      "capsule",
      "plane",
      "polyhedron",
    ]),
    size: positive.default([1, 1, 1]),
    radius: num.min(0.01).max(16).default(0.5),
    topRadius: num.min(0).max(16).default(0.5),
    height: num.min(0.01).max(16).default(1),
    tube: num.min(0.01).max(4).default(0.15),
    thetaLength: num.min(0.01).max(180).default(180),
  })
  .strict();
export type GeometrySpec = z.infer<typeof geometrySchema>;
export type SceneNode =
  | {
      kind: "mesh";
      geometry: GeometrySpec;
      material: string;
      position: [number, number, number];
      rotation: [number, number, number];
      scale: [number, number, number];
    }
  | {
      kind: "group";
      children: SceneNode[];
      position: [number, number, number];
      rotation: [number, number, number];
      scale: [number, number, number];
    };
const node: z.ZodType<SceneNode> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("mesh"),
        geometry: geometrySchema,
        material: z.string().min(1).max(60),
        ...nodeTransform,
      })
      .strict(),
    z
      .object({
        kind: z.literal("group"),
        children: z.array(node).min(1).max(100),
        ...nodeTransform,
      })
      .strict(),
  ]),
) as z.ZodType<SceneNode>;
export const sceneSchema = z
  .object({
    version: z.literal(1),
    title: z.string().min(1).max(60),
    summary: z.string().max(240),
    seed: z.number().int().min(0).max(2147483647),
    environment: z
      .object({
        sky: color,
        ground: color,
        groundSize: z
          .tuple([num.min(16).max(32), num.min(16).max(32)])
          .default([24, 24]),
        fogNear: num.min(10).max(40).default(24),
        fogFar: num.min(41).max(80).default(55),
      })
      .strict(),
    materials: z
      .array(
        z
          .object({
            id: z.string().min(1).max(60),
            color,
            roughness: num.min(0).max(1).default(0.7),
            metalness: num.min(0).max(1).default(0),
            emissive: color.default("#000000"),
          })
          .strict(),
      )
      .min(1)
      .max(32),
    lighting: z
      .object({
        ambient: num.min(0.8).max(3.5).default(2.2),
        sunColor: color.default("#ffffff"),
        sunIntensity: num.min(0).max(5).default(2.8),
        sunPosition: vector.default([3, 8, 5]),
        points: z
          .array(
            z
              .object({
                position: vector,
                color,
                intensity: num.min(0).max(20),
                distance: num.min(1).max(20),
              })
              .strict(),
          )
          .max(2)
          .default([]),
      })
      .strict(),
    definitions: z
      .array(z.object({ id: z.string().min(1).max(60), node }).strict())
      .min(1)
      .max(24),
    instances: z
      .array(
        z
          .object({
            id: z.string().min(1).max(60),
            definition: z.string().min(1).max(60),
            ...nodeTransform,
            role: z.enum(["environment", "core"]).default("environment"),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type SceneSpec = z.infer<typeof sceneSchema>;
export function parseScene(input: unknown): SceneSpec {
  let count = 0;
  function guard(value: any, depth = 0) {
    if (depth > 24 || ++count > 18000) throw Error("场景结构过深或过大");
    if (value && typeof value === "object")
      for (const v of Object.values(value)) guard(v, depth + 1);
  }
  guard(input);
  const spec = sceneSchema.parse(input);
  const materials = new Set(spec.materials.map((m) => m.id));
  const defs = new Set(spec.definitions.map((d) => d.id));
  if (
    materials.size !== spec.materials.length ||
    defs.size !== spec.definitions.length ||
    new Set(spec.instances.map((i) => i.id)).size !== spec.instances.length
  )
    throw Error("场景标识重复");
  const parts = new Map<string, number>();
  function check(n: SceneNode, depth: number): number {
    if (depth > 4) throw Error("部件嵌套超过4层");
    if (n.kind === "mesh") {
      if (!materials.has(n.material)) throw Error("引用不存在的材质");
      return 1;
    }
    return n.children.reduce((s, c) => s + check(c, depth + 1), 0);
  }
  for (const d of spec.definitions) parts.set(d.id, check(d.node, 1));
  let meshes = 0;
  let cores = 0;
  for (const i of spec.instances) {
    if (!defs.has(i.definition)) throw Error("引用不存在的物体");
    meshes += parts.get(i.definition)!;
    if (i.role === "core") cores++;
  }
  if (meshes > 300 || cores > 1)
    throw Error("超过300个网格部件或多个桌面核心物体");
  return spec;
}
