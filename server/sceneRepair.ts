import { z } from "zod";
import { SceneObjectError, type SceneDiagnostic } from "../src/scene/spec";

// Untrusted, incomplete model data. It can only become a SceneSpec through the builder.
export type Draft = Record<string, any>;
export class FieldError extends Error {
  constructor(readonly field: string, message: string) {
    super(message);
  }
}
const collections = ["materials", "definitions", "instances", "distributions"] as const;
type Collection = (typeof collections)[number];
const labels: Record<Collection, string> = {
  materials: "材质", definitions: "模型", instances: "物体", distributions: "物体分布",
};
const isCollection = (key: string): key is Collection =>
  collections.some((name) => key === name);
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[\p{L}\p{N}_. -]{1,60}$/u.test(id);

export function failure(code: string, message: string): SceneDiagnostic {
  return { kind: "error", code, message };
}

// Never forward raw JSON, Zod input values, provider errors or stack traces.
export function describeFailure(error: unknown, draft: Draft): SceneDiagnostic[] {
  if (error instanceof SyntaxError)
    return [failure("json", "模型返回的 JSON 不完整，无法读取。")];
  if (error instanceof FieldError)
    return [{ ...failure("field", error.message + "。"), field: error.field }];
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => {
      const field = issue.path.join(".");
      const [key, index] = issue.path;
      const list = typeof key === "string" && isCollection(key) ? key : undefined;
      const id = list && typeof index === "number" ? draft?.[list]?.[index]?.id : undefined;
      const objectId = validId(id) ? id : undefined;
      const subject = list && objectId ? labels[list] + "“" + objectId + "”" : "";
      const reason = issue.code === "too_big" ? "不能超过 " + issue.maximum
        : issue.code === "too_small" ? "不能小于 " + issue.minimum
        : issue.code === "unrecognized_keys" ? "含有不支持的字段"
        : issue.code === "invalid_value" ? "不在允许的取值范围内"
        : "缺失或格式不正确";
      return { ...failure("schema", subject + (field || "数据结构") + reason + "。"), field, objectId };
    });
  }
  if (error instanceof SceneObjectError) {
    let field = error.collection, id = error.id;
    // Generated scatter/array items can only be repaired via their source distribution.
    if (field === "instances" && !draft.instances.some((i: Draft) => i.id === id)) {
      const source = draft.distributions?.find((d: Draft) =>
        id.startsWith(d.id + "-") && /^\d+$/.test(id.slice(d.id.length + 1)));
      if (source) {
        field = "distributions";
        id = source.id;
      }
    }
    const objectId = validId(id) ? id : undefined;
    const subject = labels[field] + (objectId ? "“" + objectId + "”" : "");
    const reason = /^[\p{Script=Han}0-9.，：、× a-z]{1,80}$/u.test(error.reason)
      ? error.reason : "几何数据无效";
    return [{ ...failure("object", subject + reason + "。"), field, objectId }];
  }
  // Fixed messages from the local validators only. Unknown exceptions get a generic error.
  const message = error instanceof Error ? error.message : "";
  const safe = /^[\p{Script=Han}0-9，、 ]{2,70}$/u.test(message);
  return [failure("validation", safe ? message + "。" : "数据结构或几何参数无效。")];
}

// Top-level fields without IDs may only be replaced by name, never by a JSON path.
export function fieldRepair(draft: Draft, issues: SceneDiagnostic[], allowed: string[]) {
  const fields = [...new Set(issues.map((issue) => issue.field?.split(".")[0] ?? ""))];
  if (!draft || !fields.length || fields.some((key) => !allowed.includes(key))) return;
  const prompt = { problems: issues.slice(0, 16), replaceFields: fields,
    previous: Object.fromEntries(fields.map((key) => [key, draft[key]])) };
  function merge(response: unknown): Draft {
    if (!response || typeof response !== "object" || Array.isArray(response) ||
        Object.keys(response).some((key) => !fields.includes(key)))
      throw Error("修复结果超出了允许修改的字段范围");
    return { ...draft, ...response };
  }
  return { prompt, merge };
}

const patchItem = z.object({ id: z.string().min(1).max(60) }).passthrough();
const patchSchema = z.object({
  materials: z.array(patchItem).max(32).optional(),
  definitions: z.array(patchItem).max(24).optional(),
  instances: z.array(patchItem).max(100).optional(),
  distributions: z.array(patchItem).max(16).optional(),
}).strict();

export function scopedRepair(draft: Draft, issues: SceneDiagnostic[]) {
  const replacements: Record<Collection, Set<string>> = {
    materials: new Set(), definitions: new Set(), instances: new Set(), distributions: new Set(),
  };
  const missing = new Set<string>();
  if (!draft || !collections.every((key) =>
    (key === "distributions" && draft[key] === undefined) ||
    (Array.isArray(draft[key]) && draft[key].every((item: Draft) => typeof item?.id === "string") &&
      new Set(draft[key].map((item: Draft) => item.id)).size === draft[key].length))) return;

  for (const issue of issues) {
    const id = issue.objectId;
    const key = issue.field?.split(".")[0] ?? "";
    if (!id) return;
    if (issue.code === "missing_item") {
      missing.add(id);
    } else if (isCollection(key) && draft[key]?.some((item: Draft) => item.id === id)) {
      replacements[key].add(id);
    } else return;
  }

  const affected: Draft = {};
  for (const key of collections) {
    if (replacements[key].size)
      affected[key] = draft[key].filter((item: Draft) => replacements[key].has(item.id));
  }
  const prompt = {
    problems: issues,
    replaceOnlyTheseItems: affected,
    missingDefinitionIds: [...missing],
    materialIds: draft.materials.map((m: Draft) => m.id),
    definitionIds: draft.definitions.map((d: Draft) => d.id),
    placements: draft.instances.map(({ id, definition, role, position }: Draft) =>
      ({ id, definition, role, position })),
    distributionIds: draft.distributions?.map((d: Draft) => d.id),
  };

  function merge(response: unknown): Draft {
    const patch = patchSchema.parse(response);
    const result = { ...draft };
    const forbidden = () => { throw Error("修复结果超出了允许修改的物体范围"); };
    for (const key of collections) {
      if (!patch[key]?.length) continue;
      const items: Draft[] = [...(draft[key] ?? [])];
      const changed = new Set<string>();
      for (const item of patch[key]) {
        if (changed.has(item.id)) forbidden();
        changed.add(item.id);
        const index = items.findIndex((v) => v.id === item.id);
        if (index >= 0) {
          if (!replacements[key].has(item.id)) forbidden();
          items[index] = item;
        } else {
          // New items must directly implement a named omission using existing materials.
          const definition = key === "definitions" ? item.id : item.definition;
          if (key === "materials" || typeof definition !== "string" || !missing.has(definition))
            forbidden();
          items.push(item);
        }
      }
      result[key] = items;
    }
    return result;
  }

  return { prompt, merge };
}
