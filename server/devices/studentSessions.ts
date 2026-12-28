import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cancelRecording, dispatch, speechCommand, uiCommand } from "./client";
import type { DeviceRegistry } from "./registry";
import type { TranscriptOutcome } from "./pipeline";

const id = z.string().min(1).max(128);
const student = z.enum(["chen", "lin"]);
const binding = z.object({
  kind: z.literal("bind"),
  sessionId: id,
  projectId: id,
  topicId: id,
  members: z.array(student).max(2),
});
const action = z.object({
  kind: z.enum(["begin", "ready", "cancel", "confirm"]),
  memberId: student,
  requestId: id,
  text: z.string().trim().min(1).max(10000).optional(),
});
type Binding = z.infer<typeof binding>;
type Socket = { send(data: string): void };
type Job = {
  owner: Binding;
  memberId: string;
  requestId: string;
  deviceId?: string;
  phase: "generating" | "ready" | "recording" | "transcribing";
  text?: string;
  displayed?: boolean;
  page: number;
  expires: number;
};

function matches(owner: Binding, current: Binding, memberId: string) {
  return owner.sessionId === current.sessionId && owner.projectId === current.projectId &&
    owner.topicId === current.topicId && current.members.some((id) => id === memberId);
}

// 每台机器人只绑定一个正在操作的讨论页。设备回调不带项目 ID，
// 所以生成、上屏、确认与转写都要沿用操作开始时的归属。
export class StudentSessions {
  private tabs = new Map<Socket, Binding>();
  private jobs = new Map<string, Job>();
  private writes = new Map<string, Promise<void>>();
  private offline = new Set<string>();
  private transcriptions = new WeakSet<Promise<TranscriptOutcome>>();
  private resetPending = new Set<string>();

  constructor(
    private registry: DeviceRegistry,
    private fetchImpl: typeof fetch,
    private paginate: (text: string) => string[],
  ) {}

  detach(ws: Socket) {
    this.tabs.delete(ws);
  }

  private send(job: Job, event: string, text?: string) {
    const client = [...this.tabs].reverse().find(([, tab]) => matches(job.owner, tab, job.memberId));
    if (!client) return;
    const { memberId, requestId, owner } = job;
    client[0].send(JSON.stringify({
      kind: "student", event, memberId, requestId, text,
      projectId: owner.projectId, topicId: owner.topicId,
    }));
  }

  private start(owner: Binding, memberId: string, requestId: string, recording = false) {
    const job: Job = {
      owner, memberId, requestId, page: 0,
      deviceId: this.registry.findByMember(memberId)?.id,
      phase: recording ? "recording" : "generating",
      expires: Date.now() + 60000,
    };
    this.jobs.set(memberId, job);
    this.send(job, recording ? "recording" : "generate");
  }

  // 同一设备串行下发，取消时让 idle 排在已发出的文字之后。
  private enqueue(deviceId: string, task: () => Promise<void>) {
    const pending = (this.writes.get(deviceId) ?? Promise.resolve()).then(task);
    this.writes.set(deviceId, pending);
    void pending.finally(() => {
      if (this.writes.get(deviceId) === pending) this.writes.delete(deviceId);
    });
  }

  leave(deviceId: string) {
    const device = this.registry.get(deviceId);
    const job = device && this.jobs.get(device.memberId);
    if (job?.deviceId === deviceId) this.finish(job, "cancelled", undefined, false);
    this.resetPending.delete(deviceId);
  }

  connectivity(deviceId: string, online: boolean) {
    if (!online) {
      this.offline.add(deviceId);
      return;
    }
    if (!this.offline.delete(deviceId)) return;
    const device = this.registry.get(deviceId);
    const job = device && this.jobs.get(device.memberId);
    if (job?.text) this.display(job);
    else if (!job && this.resetPending.has(deviceId)) this.reset(deviceId);
  }

  private reset(deviceId: string, stopRecording = false) {
    this.enqueue(deviceId, async () => {
      const device = this.registry.get(deviceId);
      if (!device || this.jobs.has(device.memberId)) return;
      if (stopRecording && device.recording) {
        await cancelRecording(device.baseUrl, this.fetchImpl);
        if (this.jobs.has(device.memberId)) return;
        this.registry.releaseLock(deviceId);
      }
      if (this.registry.get(deviceId)?.recording) return;
      this.registry.setUiMode(deviceId, "idle");
      const result = await dispatch(device.baseUrl, uiCommand("idle"), this.fetchImpl);
      if (result.ok) this.resetPending.delete(deviceId);
      else this.resetPending.add(deviceId);
    });
  }

  private display(job: Job) {
    const deviceId = job.deviceId;
    if (!deviceId || !job.text) return;
    const pages = this.paginate(job.text);
    const page = job.page % pages.length;
    this.enqueue(deviceId, async () => {
      const device = this.registry.get(deviceId);
      if (!device || device.recording || this.jobs.get(device.memberId) !== job) return;
      // /draft 单次写入正文并切换界面，避免短暂显示上一次的正文。
      const result = await dispatch(device.baseUrl, speechCommand(pages[page], page), this.fetchImpl);
      if (this.jobs.get(device.memberId) !== job) return;
      job.displayed = result.ok;
      if (result.ok) {
        this.resetPending.delete(deviceId);
        this.registry.setUiMode(deviceId, "draft");
      }
    });
  }

  private finish(job: Job, event: string, text?: string, idle = true) {
    if (this.jobs.get(job.memberId) !== job) return;
    this.jobs.delete(job.memberId);
    this.send(job, event, text);
    if (idle && job.deviceId) this.reset(job.deviceId, job.phase === "recording");
  }

  receive(ws: Socket, data: string) {
    let raw: unknown;
    try { raw = JSON.parse(data); } catch { return; }
    const bind = binding.safeParse(raw);
    if (bind.success) {
      const current = bind.data;
      this.tabs.delete(ws);
      this.tabs.set(ws, current);
      for (const job of this.jobs.values()) {
        if (job.owner.sessionId !== current.sessionId) continue;
        if (!matches(job.owner, current, job.memberId)) this.finish(job, "cancelled");
        else if (job.phase === "ready") this.send(job, "draft", job.text);
        else this.send(job, job.phase === "generating" ? "generate" : job.phase);
      }
      return;
    }
    const owner = this.tabs.get(ws);
    const input = action.safeParse(raw);
    if (!owner || !input.success || !owner.members.includes(input.data.memberId)) return;
    const { kind, memberId, requestId, text } = input.data;
    const job = this.jobs.get(memberId);
    if (kind === "begin") {
      if (!this.registry.findByMember(memberId) || (job && !matches(job.owner, owner, memberId))) {
        // 未接入或设备由另一页使用时，网页仍可独立起草，无需占用设备。
        ws.send(JSON.stringify({ ...owner, kind: "student", event: "generate", memberId, requestId }));
      } else if (!job) this.start(owner, memberId, requestId);
      else {
        if (job.text) this.send(job, "draft", job.text);
        else this.send(job, job.phase === "generating" ? "generate" : job.phase);
      }
      return;
    }
    if (!job || job.requestId !== requestId || !matches(job.owner, owner, memberId)) return;
    if (kind === "cancel") this.finish(job, "cancelled");
    if (kind === "confirm" && job.phase === "ready") this.finish(job, "sent", job.text);
    if (kind === "ready" && job.phase === "generating" && text) {
      job.phase = "ready";
      job.expires = Infinity;
      job.text = text;
      this.display(job);
    }
  }

  // 只有真实设备按过 Agent 或录音才会进入这里，旧客户端仍可走原有 /draft。
  deviceEvent(deviceId: string, event: string) {
    const device = this.registry.get(deviceId);
    if (!device) return;
    const memberId = device.memberId;
    const job = this.jobs.get(memberId);
    const owner = [...this.tabs.values()].reverse().find((tab) => tab.members.some((id) => id === memberId));
    if (event === "record.start") {
      if (job) this.finish(job, "cancelled", undefined, false);
      if (owner) this.start(owner, memberId, randomUUID(), true);
    } else if (event === "agent.request") {
      if (job?.phase === "ready") this.display(job);
      else if (!job && owner) this.start(owner, memberId, randomUUID());
      else if (!job) this.reset(deviceId);
    } else if (event === "record.cancel" && job?.phase === "recording") {
      this.finish(job, "cancelled");
    } else if (event === "draft.nextPage" && job?.text) {
      job.page++;
      this.display(job);
    } else if (this.resetPending.has(deviceId) && !job) this.reset(deviceId);
    else if (job?.text && !job.displayed) this.display(job);
  }

  confirmDevice(deviceId: string) {
    const device = this.registry.get(deviceId);
    const job = device && this.jobs.get(device.memberId);
    if (!job || job.deviceId !== deviceId || !job.displayed || !job.text) return;
    if (![...this.tabs.values()].some((tab) => matches(job.owner, tab, job.memberId))) return;
    this.finish(job, "sent", job.text, false);
    return { text: job.text, requestId: job.requestId };
  }

  async transcribe(deviceId: string, result: Promise<TranscriptOutcome>) {
    const device = this.registry.get(deviceId);
    const job = device && this.jobs.get(device.memberId);
    if (!job || job.phase !== "recording") return;
    // 设备管线会复用未完成的 Promise，不能把上一段录音写入新话题。
    if (this.transcriptions.has(result)) {
      this.finish(job, "error", "上一段录音仍在识别，请稍后重新录音。");
      return;
    }
    this.transcriptions.add(result);
    job.phase = "transcribing";
    this.send(job, "transcribing");
    const outcome = await result.catch(() => ({ ok: false as const, message: "语音识别失败，请重试。" }));
    if (outcome.ok) this.finish(job, "sent", outcome.text, false);
    else this.finish(job, "error", outcome.message, false);
  }

  sweep() {
    for (const job of this.jobs.values()) {
      if ([...this.tabs.values()].some((tab) => matches(job.owner, tab, job.memberId))) {
        if (job.phase === "ready") {
          job.expires = Infinity;
          continue;
        }
      } else if (job.expires === Infinity) job.expires = Date.now() + 60000;
      if (job.expires < Date.now()) this.finish(job, "error", "操作超时，请重试");
    }
  }
}
