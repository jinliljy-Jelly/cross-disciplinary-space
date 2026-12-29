import { z } from "zod";
import { buildScene, fitSceneLayout } from "../src/scene/builder";
import {
  planSchema, worldSchema, type SceneDiagnostic, type ScenePlan, type SceneSpec,
} from "../src/scene/spec";
import { describeFailure, FieldError, type Draft } from "./sceneRepair";

// Only the online planner supplies this manifest. Store the original V2 contract.
const requirement = z.object({
  definition: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/),
  name: z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N} ·（）()_-]+$/u),
  role: z.enum(["core", "environment"]),
  count: z.number().int().min(1).max(100).default(1),
  required: z.boolean().default(false),
}).strict();

const generationPlan = planSchema.extend({
  requirements: z.array(requirement).max(24),
  emptyTable: z.string().trim().min(2).max(100).optional(),
});
export const planFields = Object.keys(generationPlan.shape);

export function readPlan(input: unknown, description: string) {
  const { requirements, emptyTable, ...plan } = generationPlan.parse(input);
  const core = requirements.filter((r) => r.role === "core");
  if (emptyTable && !description.includes(emptyTable))
    throw new FieldError("emptyTable", "空桌要求必须引用场景描述原文");
  if (core.length !== (emptyTable ? 0 : 1) || core.some((r) => r.count !== 1))
    throw new FieldError("requirements", "除明确要求空桌外，规划须指定一个桌面模型");
  if (core.length) core[0].required = true;
  if (new Set(requirements.map((r) => r.definition)).size !== requirements.length)
    throw new FieldError("requirements", "物体清单的模型标识重复");
  if (new Set(plan.zones.map((z) => z.id)).size !== plan.zones.length)
    throw new FieldError("zones", "空间分区标识重复");
  if (plan.basePreset) {
    delete plan.world;
    delete plan.architecture;
  } else {
    plan.world ??= worldSchema.parse({ landscape: "ridges" });
  }
  return { plan, requirements };
}

type Planning = ReturnType<typeof readPlan>;
type Requirement = Planning["requirements"][number];

function normalizeMaterials(value: Draft, fixed: SceneDiagnostic[]) {
  if (!Array.isArray(value.materials)) return;
  for (const [index, m] of value.materials.entries()) {
    if (!m || typeof m !== "object") continue;
    const flags = ["glass", "metal", "glow"].filter((key) => m[key] === true);
    const glassParams = m.opacity !== undefined || m.ior !== undefined;
    const finish = flags[0] ?? (glassParams ? "glass" : undefined);
    if (!finish || flags.length > 1 || (glassParams && finish !== "glass")) continue;
    if (m.finish !== undefined && (m.finish !== finish || !flags.length)) continue;
    // Keep every other key/parameter for the strict parser, including out-of-range values.
    m.finish = finish;
    if (flags.length) delete m[finish];
    const label = finish === "glass" ? "玻璃" : finish === "metal" ? "金属" : "发光";
    fixed.push({ kind: "fixed", code: "material", field: "materials." + index + ".finish",
      message: "已将第 " + (index + 1) + " 项材质规范为" + label + "材质。" });
  }
}

function placeCore(value: Draft, core: Requirement | undefined, fixed: SceneDiagnostic[]) {
  const { definitions, instances, distributions = [] } = value;
  if (!core || !Array.isArray(definitions) || !Array.isArray(instances) ||
      !Array.isArray(distributions) || instances.some((i) => i?.role === "core")) return;
  const id = core.definition;
  if (definitions.filter((d) => d?.id === id).length !== 1 ||
      distributions.some((d) => d?.definition === id)) return;
  const matches = instances.filter((i) => i?.definition === id);
  if (!matches.length) {
    const used = new Set([...instances, ...distributions].map((i) => i?.id));
    let suffix = 1;
    while (used.has("tabletop-" + suffix)) suffix++;
    instances.push({ id: "tabletop-" + suffix, definition: id, role: "core" });
  } else if (matches.length === 1 && !matches[0].exterior &&
             (matches[0].role === undefined || matches[0].role === "environment")) {
    matches[0].role = "core";
  } else return;
  fixed.push({ kind: "fixed", code: "tabletop", objectId: id,
    message: "已" + (matches.length ? "将“" + core.name + "”调整到桌面。" : "在桌面补放“" + core.name + "”。") });
}

function attachPlan(value: Draft, plan: ScenePlan, seed: number) {
  value.seed = seed;
  value.plan = plan;
  // Only the server is allowed to produce layout overrides.
  delete value.layoutOverrides;
  const env = value.environment;
  if (!env || typeof env !== "object") return;
  if (plan.basePreset) env.basePreset = plan.basePreset;
  else delete env.basePreset;
  if (plan.basePreset || plan.architecture) delete env.terrain;
  if (plan.atmosphere) {
    env.sky = plan.atmosphere.sky;
    env.ground = plan.atmosphere.ground;
  }
}

type Instance = Pick<SceneSpec["instances"][number], "role" | "definition">;
function omissions(requirements: Requirement[], instances: Instance[]): SceneDiagnostic[] {
  const issues: SceneDiagnostic[] = [];
  for (const r of requirements) {
    const count = instances.filter((i) => i.role === r.role && i.definition === r.definition).length;
    if (count >= r.count) continue;
    const subject = (r.role === "core" ? "桌面模型" : "") + "“" + r.name + "”";
    issues.push({
      kind: r.required ? "error" : "missing",
      code: "missing_item", objectId: r.definition,
      message: count ? subject + "需要 " + r.count + " 个，当前只有 " + count + " 个。"
        : "缺少" + subject + "。",
    });
  }
  return issues;
}

export interface Candidate {
  spec: SceneSpec;
  warnings: string[];
  quality: { meshCount: number; triangles: number; worldInstances: number; worldTriangles: number };
}
export interface Check {
  candidate?: Candidate;
  issues: SceneDiagnostic[];
  fixed: SceneDiagnostic[];
}

// The draft is the owned JSON response, never a persisted project. fitSceneLayout parses
// a fresh copy, so retries always start from authored placements, not fitted coordinates.
export function checkScene(value: Draft, planning: Planning, seed: number): Check {
  const fixed: SceneDiagnostic[] = [];
  const { plan, requirements } = planning;
  const core = requirements.find((r) => r.role === "core");
  try {
    if (value?.version !== 2) throw Error("建模结果必须使用场景版本 2");
    attachPlan(value, plan, seed);
    normalizeMaterials(value, fixed);
    placeCore(value, core, fixed);
    const fitted = fitSceneLayout(value);
    const built = buildScene(fitted.spec);
    try {
      const issues = omissions(requirements, built.instances);
      for (const item of built.instances) {
        if (item.role === "core" && item.definition !== core?.definition)
          issues.push({ kind: "error", code: "wrong_core", field: "instances", objectId: item.id,
            message: core ? "桌面展示物与规划不一致。" : "场景要求保留空桌，仍有桌面展示物。" });
      }
      if (issues.some((d) => d.kind === "error")) return { issues, fixed };
      return {
        issues, fixed,
        candidate: {
          spec: built.spec, warnings: fitted.warnings,
          quality: {
            meshCount: built.meshCount, triangles: built.triangles,
            worldInstances: built.world?.instances ?? 0, worldTriangles: built.world?.triangles ?? 0,
          },
        },
      };
    } finally {
      built.dispose();
    }
  } catch (error) {
    const issues = describeFailure(error, value);
    // Report obvious omissions alongside schema errors to share one repair.
    // Only actual expanded instances count for the final check above.
    if (Array.isArray(value?.instances) && Array.isArray(value?.definitions)) {
      const defined = new Set(value.definitions.map((d: Draft) => d?.id));
      const authored = value.instances.filter((i: Draft) => i && defined.has(i.definition))
        .map((i: Draft) => ({ definition: i.definition, role: i.role ?? "environment" }));
      const distributed = new Set(Array.isArray(value.distributions)
        ? value.distributions.map((d: Draft) => d?.definition) : []);
      issues.push(...omissions(requirements.filter((r) => !distributed.has(r.definition)), authored));
    }
    return { issues, fixed };
  }
}
