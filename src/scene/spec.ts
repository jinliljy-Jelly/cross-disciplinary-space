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
export const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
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
      "roundedBox",
      "extrude",
      "lathe",
      "tube",
      "rock",
    ]),
    size: positive.default([1, 1, 1]),
    radius: num.min(0.01).max(16).default(0.5),
    topRadius: num.min(0).max(16).default(0.5),
    height: num.min(0.01).max(16).default(1),
    tube: num.min(0.01).max(4).default(0.15),
    thetaLength: num.min(0.01).max(180).default(180),
    bevel: num.min(0).max(1).default(0.1),
    depth: num.min(0.01).max(16).default(1),
    profile: z
      .array(z.tuple([num.min(-16).max(16), num.min(-16).max(16)]))
      .min(2)
      .max(24)
      .optional(),
    path: z.array(vector).min(2).max(24).optional(),
    irregularity: num.min(0).max(0.6).default(0.25),
    seed: num.int().min(0).max(2147483647).default(1),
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
// 只有启用大尺度环境的 V2 方案使用这些参数。局部道具仍沿用旧版坐标与预算。
export const worldSchema = z
  .object({
    landscape: z.enum(["ridges", "grove", "city", "seabed"]),
    radius: num.min(160).max(2000).default(900),
    relief: num.min(0).max(1).default(0.55),
  })
  .strict();

export const architectureSchema = z
  .object({
    kind: z.enum(["dome", "vault", "frame"]),
    radius: num.min(15).max(18).default(15.6),
    height: num.min(10).max(15).default(12),
    bays: num.int().min(8).max(24).default(16),
    curvature: num.min(0.65).max(1.35).default(1),
    glazing: z.boolean().default(true),
    opening: num.int().min(0).max(3).default(0),
    frame: color.default("#e1e6ec"),
    accent: color.default("#72deff"),
    glass: color.default("#aadbea"),
    opacity: num.min(0.04).max(0.45).default(0.12),
    deck: color.default("#586675"),
  })
  .strict();
export type Architecture = z.infer<typeof architectureSchema>;

export const planSchema = z
  .object({
    version: z.literal(1),
    title: z.string().min(1).max(60),
    spaceType: z.enum(["indoor", "outdoor", "semiOpen"]),
    concept: z.string().min(1).max(600),
    landmarks: z.array(z.string().min(1).max(160)).min(2).max(8),
    zones: z
      .array(
        z
          .object({
            id: z.string().min(1).max(40),
            layer: z.enum(["foreground", "middle", "background"]),
            purpose: z.string().min(1).max(160),
            center: z.tuple([num.min(-14).max(14), num.min(-14).max(14)]),
            size: z.tuple([num.min(0.2).max(28), num.min(0.2).max(28)]),
          })
          .strict(),
      )
      .min(3)
      .max(8),
    circulation: z
      .array(
        z
          .object({
            points: z.array(vector).min(2).max(12),
            width: num.min(0.3).max(3),
          })
          .strict(),
      )
      .max(4),
    relationships: z.array(z.string().max(180)).max(8),
    palette: z.array(color).min(3).max(6),
    lightDirection: vector,
    world: worldSchema.optional(),
    architecture: architectureSchema.optional(),
    atmosphere: z
      .object({
        sky: color,
        ground: color,
        horizon: color.optional(),
        fogDensity: num.min(0.0003).max(0.018).optional(),
        particles: z.enum(["dust", "plankton", "none"]).optional(),
        exposure: num.min(0.75).max(1.6).optional(),
      })
      .strict()
      .optional(),
    basePreset: z.enum(["mars-dome"]).optional(),
  })
  .strict();
export type ScenePlan = z.infer<typeof planSchema>;
// 仅用于生成响应，不随 SceneSpec 持久化。
export type SceneDiagnostic = {
  kind: "fixed" | "missing" | "error";
  code: string;
  message: string;
  field?: string;
  objectId?: string;
};
export class SceneObjectError extends Error {
  constructor(
    readonly collection: "materials" | "definitions" | "instances" | "distributions",
    readonly id: string,
    readonly reason: string,
  ) {
    super(`物体 ${id} ${reason}`);
  }
}
export const terrainSchema = z
  .object({
    amplitude: num.min(0).max(2.5).default(0.5),
    frequency: num.min(0.05).max(1).default(0.25),
    seed: num.int().min(0).max(2147483647).default(1),
    features: z
      .array(
        z
          .object({
            type: z.enum(["hill", "crater"]),
            center: z.tuple([num.min(-16).max(16), num.min(-16).max(16)]),
            radius: num.min(0.3).max(8),
            height: num.min(0).max(3),
          })
          .strict(),
      )
      .max(12)
      .default([]),
  })
  .strict();
export const distributionSchema = z
  .object({
    id: z.string().min(1).max(60),
    definition: z.string().min(1).max(60),
    type: z.enum(["array", "path", "scatter"]),
    count: num.int().min(1).max(100),
    start: vector.default([0, 0, 0]),
    step: vector.default([1, 0, 0]),
    path: z.array(vector).min(2).max(24).optional(),
    area: z
      .tuple([
        num.min(-16).max(16),
        num.min(-16).max(16),
        num.min(-16).max(16),
        num.min(-16).max(16),
      ])
      .optional(),
    scaleRange: z
      .tuple([num.min(0.1).max(4), num.min(0.1).max(4)])
      .default([1, 1]),
    minDistance: num.min(0).max(8).default(0.5),
    rotationJitter: num.min(0).max(180).default(0),
    seed: num.int().min(0).max(2147483647).default(1),
    cutaway: z.boolean().default(false),
  })
  .strict();
export const sceneSchema = z
  .object({
    version: z.union([z.literal(1), z.literal(2)]),
    plan: planSchema.optional(),
    distributions: z.array(distributionSchema).max(16).default([]),
    layoutOverrides: z
      .array(
        z
          .object({
            id: z.string().max(80),
            position: vector,
            scale: positive.optional(),
          })
          .strict(),
      )
      .max(300)
      .default([]),
    title: z.string().min(1).max(60),
    summary: z.string().max(240),
    seed: z.number().int().min(0).max(2147483647),
    environment: z
      .object({
        sky: color,
        terrain: terrainSchema.optional(),
        ground: color,
        groundSize: z
          .tuple([num.min(16).max(32), num.min(16).max(32)])
          .default([24, 24]),
        fogNear: num.min(10).max(40).default(24),
        fogFar: num.min(41).max(80).default(55),
        basePreset: z.enum(["mars-dome"]).optional(),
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
            finish: z
              .enum(["glass", "metal", "stone", "tile", "glow", "natural"])
              .optional(),
            opacity: num.min(0.04).max(1).optional(),
            ior: num.min(1).max(2.3).optional(),
            emissiveIntensity: num.min(0).max(4).optional(),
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
            exterior: z.boolean().optional(),
            cutaway: z.boolean().default(false),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type SceneSpec = z.infer<typeof sceneSchema>;
export type SceneSpecV1 = SceneSpec & { version: 1 };
export type SceneSpecV2 = SceneSpec & { version: 2 };
export type Distribution = z.infer<typeof distributionSchema>;
export type TerrainSpec = z.infer<typeof terrainSchema>;
export function parseScene(input: unknown): SceneSpec {
  let count = 0;
  function guard(value: any, depth = 0) {
    if (depth > 24 || ++count > 45000) throw Error("场景结构过深或过大");
    if (value && typeof value === "object")
      for (const v of Object.values(value)) guard(v, depth + 1);
  }
  guard(input);
  const spec = sceneSchema.parse(input);
  if (
    spec.version === 1 &&
    (spec.distributions.length ||
      spec.environment.terrain ||
      spec.environment.basePreset ||
      spec.materials.some(
        (m) =>
          m.finish ||
          m.opacity != null ||
          m.ior != null ||
          m.emissiveIntensity != null,
      ) ||
      spec.plan)
  )
    throw Error("V1不支持V2扩展字段");
  if (
    spec.plan?.basePreset &&
    spec.environment.basePreset &&
    spec.plan.basePreset !== spec.environment.basePreset
  )
    throw Error("基础预设与空间规划不一致");
  if (spec.environment.basePreset && spec.environment.terrain)
    throw Error("火星穹顶基础预设已提供地形，请移除自定义地形");
  if (spec.plan?.world && (spec.environment.basePreset || spec.plan.basePreset))
    throw Error("基础预设不能叠加另一套环境");
  if (spec.plan?.architecture && !spec.plan.world)
    throw Error("参数化建筑需要 world 环境");
  if (spec.plan?.architecture && spec.environment.terrain)
    throw Error("参数化建筑已提供平台，请移除室内地形");
  for (const i of spec.instances)
    if (i.exterior && (!spec.plan?.world || i.role === "core"))
      throw new SceneObjectError("instances", i.id, "仅大尺度场景的环境物体可以放在室外");
  for (const m of spec.materials)
    if ((m.opacity != null || m.ior != null) && m.finish !== "glass")
      throw new SceneObjectError("materials", m.id, "仅玻璃材质支持 opacity 与 ior");
  if (
    spec.plan &&
    new Set(spec.plan.zones.map((z) => z.id)).size !== spec.plan.zones.length
  )
    throw Error("空间分区标识重复");
  const materials = new Set(spec.materials.map((m) => m.id));
  const defs = new Set(spec.definitions.map((d) => d.id));
  if (
    materials.size !== spec.materials.length ||
    defs.size !== spec.definitions.length ||
    new Set(spec.instances.map((i) => i.id)).size !== spec.instances.length
  )
    throw Error("场景标识重复");
  const parts = new Map<string, number>();
  function check(n: SceneNode, depth: number, id: string): number {
    if (depth > 4) throw new SceneObjectError("definitions", id, "部件嵌套超过4层");
    if (n.kind === "mesh") {
      if (
        spec.version === 1 &&
        ["roundedBox", "extrude", "lathe", "tube", "rock"].includes(
          n.geometry.type,
        )
      )
        throw Error("V1不支持新几何体");
      if (!materials.has(n.material))
        throw new SceneObjectError("definitions", id, "引用不存在的材质");
      return 1;
    }
    return n.children.reduce((s, c) => s + check(c, depth + 1, id), 0);
  }
  for (const d of spec.definitions) parts.set(d.id, check(d.node, 1, d.id));
  let meshes = 0;
  let cores = 0;
  for (const i of spec.instances) {
    if (!defs.has(i.definition))
      throw new SceneObjectError("instances", i.id, "引用不存在的物体");
    meshes += parts.get(i.definition)!;
    if (i.role === "core") cores++;
  }
  const ids = new Set(spec.instances.map((i) => i.id));
  for (const d of spec.distributions) {
    if (ids.has(d.id)) throw Error("分布标识重复");
    ids.add(d.id);
    const invalid = (message: string) => new SceneObjectError("distributions", d.id, message);
    if (!defs.has(d.definition)) throw invalid("分布引用不存在的物体");
    if (d.type === "path" && !d.path) throw invalid("路径分布缺少路径");
    if (
      d.type === "scatter" &&
      (!d.area || d.area[0] >= d.area[2] || d.area[1] >= d.area[3])
    )
      throw invalid("散布区域无效");
    if (d.scaleRange[0] > d.scaleRange[1]) throw invalid("缩放范围无效");
    meshes += parts.get(d.definition)! * d.count;
  }
  if (meshes > 300 || cores > 1)
    throw Error("超过300个网格部件或多个桌面核心物体");
  return spec;
}
