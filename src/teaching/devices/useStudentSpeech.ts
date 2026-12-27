import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { reply, type Mode } from "../ai";
import { allowAutoMention, filterAutoMention } from "../autoMention";
import { DEMO_ONLY } from "../../config";
import { uid, type Member, type Message, type Project } from "../contracts";
import { PERSONAL_IDS } from "../../memberLibrary";
import { recentMemories } from "../memory";
import { useStore } from "../store";
import { connectDeviceBridge, type StudentEvent } from "../../devices/bridge";
import { recordSpeech } from "../../devices/recordSpeech";

export function memberMemory(mode: Mode, memberId: string, project: Project) {
  if (mode === "live" && PERSONAL_IDS.includes(memberId))
    return recentMemories(useStore.getState().library, memberId, project.contextSince);
}

type Phase = "waiting" | "generating" | "draft" | "permission" | "recording" | "transcribing";
interface Job {
  requestId: string;
  member: Member;
  projectId: string;
  topicId: string;
  phase: Phase;
  controller: AbortController;
  text?: string;
  stop?: () => void;
  startedAt?: number;
  linked: boolean;
}

function currentProject() {
  const state = useStore.getState();
  return state.projects.find((p) => p.id === state.active);
}

function discussion() {
  const project = currentProject();
  return {
    projectId: project?.id ?? "",
    topicId: project?.activeTopicId || "initial",
    members: project?.slots.flatMap((m) => m && PERSONAL_IDS.includes(m.id) ? [m.id] : []) ?? [],
  };
}

export function useStudentSpeech(
  project: Project | undefined,
  mode: Mode,
  onMessage: (message: Message) => void,
) {
  const bridge = useRef<ReturnType<typeof connectDeviceBridge> | null>(null);
  const jobs = useRef(new Map<string, Job>()).current;
  const completed = useRef(new Set<string>()).current;
  const [panel, setPanel] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [states, setStates] = useState<Record<string, Job>>({});
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const publishRef = useRef(onMessage);
  publishRef.current = onMessage;

  function refresh() {
    setStates(Object.fromEntries(jobs));
  }
  function valid(job: Job) {
    const p = currentProject();
    // 用 id 比对而不是对象引用：store 每次 patch 都会替换 slots 里的对象，
    // 引用比较会让 job 被判"失效"，导致 publish() 被静默跳过、发言进不了对话。
    return jobs.get(job.member.id) === job && p?.id === job.projectId &&
      (p.activeTopicId || "initial") === job.topicId &&
      !!p.slots.some((m) => m?.id === job.member.id);
  }
  function begin(member: Member, phase: Phase, requestId = uid()): Job {
    const { projectId, topicId } = discussion();
    const job = { member, phase, projectId, topicId, requestId, controller: new AbortController(), linked: false };
    jobs.set(member.id, job);
    setErrors((prev) => ({ ...prev, [member.id]: "" }));
    refresh();
    return job;
  }
  function finish(job: Job, action?: "cancel" | "confirm") {
    if (jobs.get(job.member.id) !== job) return;
    jobs.delete(job.member.id);
    completed.add(job.requestId);
    job.controller.abort();
    if (action && job.linked)
      bridge.current?.send({ kind: action, requestId: job.requestId, memberId: job.member.id });
    refresh();
  }
  function fail(job: Job, error: unknown) {
    if (!valid(job)) return;
    finish(job, "cancel");
    const message = error instanceof Error ? error.message : String(error);
    setErrors((prev) => ({ ...prev, [job.member.id]: message }));
    setPanel(job.member.id);
  }
  function publish(job: Job, text: string, generated = false) {
    if (!valid(job) || !text.trim()) return;
    const p = currentProject()!;
    finish(job, generated ? "confirm" : undefined);
    if (p.messages.some((m) => m.id === job.requestId)) return;
    const message: Message = {
      id: job.requestId, author: { ...job.member }, text: text.trim(), kind: "statement",
      // P8：agent 代笔在发言记录里标出来源，协作记忆提取时据此排除
      source: generated ? "agent" : "human",
      ...(generated && text.includes("@我") ? { autoMention: true } : {}),
    };
    useStore.getState().patch(p.id, (project) => ({ ...project, messages: [...project.messages, message] }));
    publishRef.current(message);
    setPanel((id) => id === job.member.id ? "" : id);
  }
  async function generate(job: Job) {
    const p = currentProject()!;
    job.phase = "generating";
    refresh();
    try {
      const mode = modeRef.current;
      const { text } = await reply(mode, {
        member: job.member, topic: p.topic, messages: p.messages, text: "",
        support: true, explain: false, discipline: job.member.discipline,
        library: memberMemory(mode, job.member.id, p),
      }, job.controller.signal);
      if (!valid(job)) return;
      const latest = currentProject()!;
      const allowed = latest.slots.some((m) => m?.kind === "user") && allowAutoMention(latest.messages);
      const output = filterAutoMention(text, allowed).trim();
      if (!output) throw Error("没有生成出内容，请重试。");
      // P8：去掉草稿确认环节，点一次「让 agent 替我发言」就直接发出
      job.text = output;
      publish(job, output, true);
    } catch (error) { fail(job, error); }
  }
  function ask(member: Member) {
    if (jobs.has(member.id)) return;
    const job = begin(member, "waiting");
    job.linked = bridge.current?.send({ kind: "begin", memberId: member.id, requestId: job.requestId }) ?? false;
    if (!job.linked) void generate(job);
  }
  async function record(member: Member) {
    const previous = jobs.get(member.id);
    if (previous?.phase === "draft") finish(previous, "cancel");
    if (jobs.has(member.id)) return;
    const job = begin(member, "permission");
    try {
      const text = await recordSpeech(job.controller.signal, (stop) => {
        job.phase = "recording";
        job.startedAt = Date.now();
        job.stop = stop;
        refresh();
      }, () => {
        job.phase = "transcribing";
        refresh();
      });
      publish(job, text);
    } catch (error) {
      fail(job, error instanceof DOMException && error.name === "NotAllowedError"
        ? "麦克风权限未开启，可以输入文字或让 Agent 起草。" : error);
    }
  }

  function receive(event: StudentEvent) {
    const { requestId, memberId, text } = event;
    const p = currentProject();
    const member = p?.slots.find((m) => m?.id === memberId);
    if (!member || completed.has(requestId) || p?.messages.some((m) => m.id === requestId)) return;
    let job = jobs.get(memberId);
    if (job && job.requestId !== requestId) {
      if (event.event !== "recording" && job.phase !== "waiting") return;
      finish(job);
      job = undefined;
    }
    if (event.event === "generate" || event.event === "recording" ||
        event.event === "draft" || event.event === "transcribing") {
      job ??= begin(member, "waiting", requestId);
      job.linked = true;
      if (job.phase !== "waiting" && !(job.phase === "recording" && event.event === "transcribing")) return;
      setPanel(memberId);
      if (event.event === "generate") void generate(job);
      else {
        job.phase = event.event;
        job.text = text;
        job.startedAt = Date.now();
        refresh();
      }
      return;
    }
    if (!job || !valid(job)) return;
    switch (event.event) {
      case "sent":
        if (text) publish(job, text, job.phase === "draft");
        break;
      case "cancelled": finish(job); break;
      case "error": fail(job, text); break;
    }
  }

  useLayoutEffect(() => {
    setPanel("");
    setErrors({});
    for (const job of jobs.values()) if (!valid(job)) finish(job, "cancel");
    bridge.current?.bind();
  }, [project?.id, project?.activeTopicId, project?.slots]);

  useEffect(() => {
    if (DEMO_ONLY || !project) return;
    bridge.current = connectDeviceBridge(discussion, receive, () => {
      for (const job of jobs.values()) {
        if (job.phase === "waiting" && valid(job)) void generate(job);
      }
    });
    return () => {
      bridge.current?.close();
      bridge.current = null;
      for (const job of jobs.values()) job.controller.abort();
      jobs.clear();
    };
  }, [!!project]);

  return {
    panel, setPanel, states, errors, ask, record,
    hasVoiceInput: () => [...jobs.values()].some(job =>
      valid(job) && (job.phase === "recording" || job.phase === "transcribing")),
    cancel: (job: Job) => finish(job, "cancel"),
    confirm: (job: Job) => { if (job.text) publish(job, job.text, true); },
    /** 网页面板里以该学生身份手动输入一句话 */
    send(member: Member, text: string) {
      if (!jobs.has(member.id) && text.trim()) publish(begin(member, "waiting"), text);
    },
  };
}
