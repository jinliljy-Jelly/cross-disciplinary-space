import type { FastifyInstance } from "fastify";
import { mkdir, readFile, writeFile, rename, readdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
type Job = {
  projectId: string;
  status: string;
  taskId?: string;
  progress: number;
  createdAt: string;
  prompt: string;
  error?: string;
  credits?: number;
  cost?: number;
  url?: string;
};
const root = path.resolve(process.env.TRIPO_DATA_DIR || "data/tripo");
const jobs = new Map<string, Job>();
let reserved = false;
const idSchema = z.string().uuid();
async function persist(j: Job) {
  await mkdir(root, { recursive: true });
  const file = path.join(root, j.projectId + ".json");
  await writeFile(file + ".tmp", JSON.stringify(j));
  await rename(file + ".tmp", file);
}
async function load(id: string) {
  if (jobs.has(id)) return jobs.get(id);
  try {
    const j = JSON.parse(
      await readFile(path.join(root, id + ".json"), "utf8"),
    ) as Job;
    jobs.set(id, j);
    return j;
  } catch {
    return undefined;
  }
}
async function api(route: string, body?: unknown) {
  const base = (
    process.env.TRIPO_BASE_URL || "https://openapi.tripo3d.ai/v3"
  ).replace(/\/$/, "");
  const r = await fetch(base + route, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + process.env.TRIPO_API_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(45000),
  });
  const out = (await r.json()) as any;
  if (!r.ok || out.code !== 0)
    throw Error("Tripo 请求失败（" + r.status + "/" + out.code + "）");
  return out.data;
}
const polling = new Set<string>();
async function poll(j: Job) {
  if (polling.has(j.projectId) || !j.taskId || j.status === "ready") return;
  polling.add(j.projectId);
  try {
    const task = await api("/tasks/" + encodeURIComponent(j.taskId));
    j.progress = task.progress || 0;
    j.credits = task.credits_consumed;
    j.cost = task.cost_amount;
    if (task.status === "success") {
      j.status = "saving";
      await persist(j);
      const url = task.output?.model_url;
      if (!url || new URL(url).protocol !== "https:")
        throw Error("invalid link");
      const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw Error("download");
      const bytes = Buffer.from(await r.arrayBuffer());
      if (
        bytes.length > 100 * 1024 * 1024 ||
        bytes.toString("ascii", 0, 4) !== "glTF"
      )
        throw Error("invalid GLB");
      await writeFile(path.join(root, j.projectId + ".glb.tmp"), bytes);
      await rename(
        path.join(root, j.projectId + ".glb.tmp"),
        path.join(root, j.projectId + ".glb"),
      );
      j.status = "ready";
      j.progress = 100;
      j.url = "/api/models/" + j.projectId + ".glb";
      delete j.error;
    } else if (
      ["failed", "cancelled", "banned", "expired"].includes(task.status)
    ) {
      j.status = "failed";
      j.error = "任务未成功，不会自动重试或新增收费任务";
    } else j.status = "running";
    await persist(j);
  } catch {
    j.error = "暂时无法查询或下载，刷新可恢复；不会重新提交生成";
    await persist(j);
  } finally {
    polling.delete(j.projectId);
  }
}
export async function registerTripo(app: FastifyInstance) {
  await mkdir(root, { recursive: true });
  const limits = new Map<string, { n: number; t: number }>();
  app.get("/api/tripo/config", async () => ({
    configured: !!process.env.TRIPO_API_KEY,
    model: "P1-20260311",
    estimatedUsd: 0.4,
    dailyLimit: Number(process.env.TRIPO_DAILY_LIMIT || 1),
  }));
  app.get("/api/tripo/projects/:id", async (req, res) => {
    const id = idSchema.safeParse((req.params as any).id);
    if (!id.success) return res.code(400).send({ error: "无效项目" });
    const j = await load(id.data);
    if (!j) return { status: "none" };
    if (j.taskId && !["ready", "failed"].includes(j.status)) await poll(j);
    return j;
  });
  app.get("/api/models/:file", async (req, res) => {
    const file = (req.params as any).file as string;
    const id = idSchema.safeParse(file.replace(/\.glb$/, ""));
    if (!id.success || file !== id.data + ".glb") return res.code(400).send();
    try {
      return res
        .type("model/gltf-binary")
        .send(await readFile(path.join(root, file)));
    } catch {
      return res.code(404).send({ error: "模型不存在" });
    }
  });
  app.post("/api/tripo/projects/:id", async (req, res) => {
    const id = idSchema.safeParse((req.params as any).id);
    const input = z
      .object({
        name: z.string().min(1).max(200),
        topic: z.string().min(1).max(2000),
        sceneDescription: z.string().max(600).optional(),
        confirm: z.literal(true),
      })
      .safeParse(req.body);
    if (!id.success || !input.success)
      return res.code(400).send({ error: "无效生成参数" });
    const now = Date.now();
    const limit = limits.get(req.ip);
    if (!limit || now - limit.t > 60000)
      limits.set(req.ip, { n: 1, t: now });
    else if (++limit.n > 10)
      return res.code(429).send({ error: "请求较多，请稍后再试" });
    if (!process.env.TRIPO_API_KEY)
      return res.code(503).send({ error: "尚未配置 Tripo Key" });
    if (reserved)
      return res.code(409).send({ error: "正在提交，请稍后查看状态" });
    reserved = true;
    try {
      const old = await load(id.data);
      if (old) return old;
      const files = await readdir(root);
      let count = 0;
      const day = new Date().toISOString().slice(0, 10);
      for (const f of files.filter((f) => f.endsWith(".json"))) {
        const j = JSON.parse(await readFile(path.join(root, f), "utf8")) as Job;
        if (j.createdAt.startsWith(day)) count++;
        if (["submitting", "running", "saving", "unknown"].includes(j.status))
          return res
            .code(409)
            .send({ error: "已有任务进行中或待核对，不会提交新的收费任务" });
      }
      if (count >= Number(process.env.TRIPO_DAILY_LIMIT || 1))
        return res.code(429).send({ error: "已达到每日生成上限（默认1个）" });
      const prompt = (
        "Create one stylized low-poly tabletop prototype, single object, no text, no people or room. User scene design brief: " +
        (input.data.sceneDescription || "") +
        ". Extract the central object from the scene brief. Project: " +
        input.data.name +
        ". Design question: " +
        input.data.topic +
        ". Single coherent object, centered, no text, no people, no room, no table, clean silhouette."
      ).slice(0, 1024);
      const j: Job = {
        projectId: id.data,
        status: "submitting",
        progress: 0,
        createdAt: new Date().toISOString(),
        prompt,
      };
      jobs.set(j.projectId, j);
      await persist(j);
      try {
        const task = await api("/generation/text-to-model", {
          prompt,
          model: "P1-20260311",
          face_limit: 8000,
          texture: true,
          pbr: true,
          texture_quality: "standard",
        });
        if (!task.task_id) throw Error("missing task");
        j.taskId = task.task_id;
        j.status = "running";
        await persist(j);
      } catch {
        j.status = "unknown";
        j.error = "提交结果未确认，已阻止重复提交。请核对 Tripo 任务记录";
        await persist(j);
      }
      return j;
    } finally {
      reserved = false;
    }
  });
}
