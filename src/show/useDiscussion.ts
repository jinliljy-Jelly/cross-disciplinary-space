import { cues, newShow } from "../showData";
import { matches, type Cue } from "../teaching/cues";
import {
  elapsedMs,
  rehearsal,
  type Rehearsal,
  type RehearsalPhase,
} from "./rehearsal";
import { speechDuration, turnGapMs } from "../teaching/speech";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReplyResult } from "../ai";
import { readingTimes } from "../useReading";
import { DEMO_ONLY } from "../config";
import {
  uid,
  type Member,
  type Message,
  type Project,
  type RoleDraft,
  type Turn,
} from "../contracts";
import { isStudent } from "../memberLibrary";
import { useStore } from "../store";
import {
  connectDeviceBridge,
  type DeviceStatus,
  type StudentEvent,
} from "../devices/bridge";
import { addressedTo, enqueue, setDraft } from "../turns";

type PlaybackMode = "simulate" | "device";
type Phase = RehearsalPhase | "manual" | "error";
export interface Job {
  requestId: string;
  member: Member;
  projectId: string;
  topicId: string;
  turn?: Turn;
  phase: Phase;
  linked?: boolean;
  result?: ReplyResult;
  startedAt?: number;
  waitForDevice?: boolean;
  simulation?: Rehearsal;
  clock?: number;
  error?: string;
}

function currentProject() {
  const s = useStore.getState();
  return s.projects.find((p) => p.id === s.active);
}
function discussion() {
  const p = currentProject();
  return {
    projectId: p?.id ?? "",
    topicId: p?.activeTopicId || "initial",
    members:
      p?.slots.flatMap((m) => (m && isStudent(m.id) ? [m.id] : [])) ?? [],
  };
}
function studentCue(cue: Cue | undefined, id: string): cue is Cue {
  return cue?.id === id && cue.role !== "mentor" && isStudent(id);
}

export function useDiscussion(
  project: Project | undefined,
  loading: boolean,
  blocked: boolean,
  onEnded: (message: Message) => void,
) {
  const bridge = useRef<ReturnType<typeof connectDeviceBridge> | null>(null);
  const [mode, setMode] = useState<PlaybackMode>("simulate");
  const [devices, setDevices] = useState<DeviceStatus | "offline" | null>(null);
  const jobs = useRef(new Map<string, Job>()).current;
  const completed = useRef(new Set<string>()).current;
  const [, refresh] = useState(0);
  const playing = useRef<Message | null>(null);
  const playback = useRef<{
    pause(): void;
    resume(): void;
    paused: boolean;
  } | null>(null);
  const [restore, setRestore] = useState(0);
  const endCallback = useRef(onEnded);
  endCallback.current = onEnded;
  function dismiss() {
    const message = playing.current;
    if (!message) return;
    playing.current = null;
    endCallback.current(message);
    redraw();
  }
  const redraw = () => refresh((n) => n + 1);
  const first = project?.turns?.[0];
  const currentTurn = () =>
    playing.current ? undefined : currentProject()?.turns?.[0];

  function valid(job: Job) {
    const p = currentProject();
    return (
      jobs.get(job.member.id) === job &&
      p?.id === job.projectId &&
      (p.activeTopicId || "initial") === job.topicId &&
      p.slots.includes(job.member) &&
      (!job.turn || currentTurn()?.id === job.turn.id)
    );
  }
  function begin(member: Member, phase: Phase, requestId = uid()) {
    const { projectId, topicId } = discussion();
    const turn = currentTurn();
    const job: Job = {
      projectId,
      topicId,
      member,
      phase,
      requestId,
      turn: turn?.memberId === member.id ? turn : undefined,
    };
    jobs.set(member.id, job);
    redraw();
    return job;
  }
  function finish(job: Job, action?: "cancel" | "confirm") {
    if (jobs.get(job.member.id) !== job) return;
    jobs.delete(job.member.id);
    completed.add(job.requestId);
    clearTimeout(job.clock);
    if (action && job.linked)
      bridge.current?.send({
        kind: action,
        memberId: job.member.id,
        requestId: job.requestId,
      });
    redraw();
  }
  function fail(job: Job, error: unknown) {
    if (!valid(job)) return;
    const voiceError =
      job.phase === "recording" || job.phase === "transcribing";
    finish(job, "cancel");
    const failed = begin(job.member, "error");
    const message = error instanceof Error ? error.message : String(error);
    failed.error = voiceError
      ? message + " 请在机器人上重试，或切换到模拟播放。"
      : message;
  }
  const [held, hold] = useState(false);
  const [fast, speed] = useState(false);
  const n = project?.showStep ?? 0;
  const cue = cues[n];
  const running = [...jobs.values()].find((job) => job.simulation);
  // 真实任务占用设备。场控可以直接定位或重开来取消模拟。
  const recording = [...jobs.values()].some(
    (j) => !j.simulation && j.phase !== "error" && j.phase !== "manual",
  );
  const pending =
    !loading &&
    !blocked &&
    !playing.current &&
    !first &&
    !recording &&
    !running;
  const awaitingVoice = pending && cue?.role === "human" ? cue.id : undefined;

  function interruptSimulation() {
    for (const job of jobs.values()) if (job.simulation) finish(job);
  }
  function commit(message: Message, scripted = false) {
    const p = currentProject();
    if (!p || playing.current || blocked || loading) return;
    interruptSimulation();
    const k = p.showStep ?? 0,
      c = cues[k];
    const ok =
      c &&
      (scripted ||
        matches(c, message.author.id, message.text) ||
        (message.source === "agent" &&
          c.id === message.author.id &&
          c.text === message.text));
    const posted = {
      ...message,
      turnId: message.id,
      scriptCue: ok ? k + 1 : undefined,
    };
    playing.current = posted;
    useStore.getState().patch(p.id, (x) => ({
      ...x,
      messages: [...x.messages, posted],
      turns: x.turns?.filter((t) => t.id !== message.id),
      showStep: ok ? k + 1 : k,
      offCue: !!c && !ok,
    }));
    redraw();
  }
  function speakScript(member: Member, text: string) {
    commit(
      {
        id: uid(),
        author: { ...member },
        kind: "statement",
        text,
        source: "agent",
      },
      true,
    );
  }
  function startSimulation(member: Member, c: Cue, action: "record" | "agent") {
    const simulation = rehearsal(c, action);
    const job = begin(member, simulation.steps[0][0]);
    job.simulation = simulation;
  }
  function readLine() {
    const p = currentProject();
    if (
      !p ||
      held ||
      loading ||
      blocked ||
      playing.current ||
      p.turns?.length ||
      [...jobs.values()].some((job) => !["error", "manual"].includes(job.phase))
    )
      return;
    const c = cues[p.showStep ?? 0];
    const author = p.slots.find((m) => m?.id === c?.id);
    if (!author || !c) return;
    const old = jobs.get(author.id);
    if (old) finish(old, "cancel");
    if (c.role === "mentor") return speakScript(author, c.text);
    startSimulation(author, c, c.role === "human" ? "record" : "agent");
  }
  function locate(k: number) {
    const p = currentProject();
    if (
      !p ||
      k < 0 ||
      k > cues.length ||
      playing.current ||
      p.turns?.length ||
      recording
    )
      return;
    for (const job of jobs.values()) finish(job, "cancel");
    setRestore((v) => v + 1);
    useStore
      .getState()
      .patch(p.id, (x) => ({ ...x, showStep: k, offCue: false }));
  }
  function reset() {
    const p = currentProject();
    if (!p || !confirm("清空本轮发言和纪要，重新开始脚本演示？")) return;
    for (const j of jobs.values()) finish(j, "cancel");
    playing.current = null;
    setRestore((v) => v + 1);
    hold(false);
    useStore
      .getState()
      .patch(p.id, () => ({ ...newShow(), id: p.id, activeTopicId: uid() }));
  }
  function submit(
    job: Job,
    text: string,
    source: NonNullable<Message["source"]>,
    channel: NonNullable<Message["channel"]> = "web",
  ) {
    if (!valid(job) || !text.trim()) return;
    // 代笔以及重连恢复的设备草稿都只允许当前角色的预制原文。
    if (source === "agent") {
      const cue = cues[currentProject()!.showStep ?? 0];
      if (!studentCue(cue, job.member.id) || cue.text !== text.trim())
        return fail(job, "请按当前剧本角色发言。");
    }
    const p = currentProject()!;
    const id = job.member.id;
    if (!isStudent(id) && (source !== "agent" || text !== job.result?.text))
      return;
    const explain = job.turn?.kind === "explain";
    const draft = isStudent(id) && !explain ? p.drafts?.[id] : undefined;
    const result = source === "agent" ? job.result : undefined;
    if (result && Array.from(text.trim()).length > 120)
      return fail(job, "回答超过 120 字，请重试。");
    const message: Message = {
      id: job.requestId,
      author: { ...job.member },
      text: text.trim(),
      kind: explain ? "explanation" : "statement",
      response: draft?.response,
      source,
      channel,
      targetId: addressedTo(p, id, text, draft?.targetId ?? result?.targetId),
      reference: draft?.reference,
      citations: result?.citations,
    };
    finish(job, source === "agent" ? "confirm" : undefined);
    useStore.getState().patch(p.id, (now) => enqueue(now, message));
  }
  function takeOver(member: Member) {
    const job = jobs.get(member.id);
    if (job?.simulation || job?.phase === "error" || job?.waitForDevice)
      finish(job, "cancel");
    if (
      !jobs.has(member.id) &&
      cue?.id === member.id &&
      cue.role === "personal"
    )
      begin(member, "manual");
  }
  function edit(member: Member, patch: Partial<RoleDraft>) {
    const p = currentProject();
    if (!isStudent(member.id) || !p?.slots.includes(member)) return;
    takeOver(member);
    useStore.getState().patch(p.id, (now) => setDraft(now, member.id, patch));
  }
  function cancel(job: Job) {
    if (!valid(job)) return;
    finish(job, "cancel");
    const c = cues[currentProject()?.showStep ?? 0];
    if (c?.role === "personal" && c.id === job.member.id)
      begin(job.member, "manual");
  }
  function record(member: Member) {
    const p = currentProject();
    const c = cues[p?.showStep ?? 0];
    if (
      !p?.slots.includes(member) ||
      !studentCue(c, member.id) ||
      playing.current ||
      p.turns?.length ||
      loading ||
      blocked ||
      (held && mode === "simulate")
    )
      return;
    const old = jobs.get(member.id);
    if (
      old &&
      !["manual", "error", "draft", "composer", "pressAgent"].includes(
        old.phase,
      )
    )
      return;
    if (old) finish(old, "cancel");
    if (mode === "simulate") {
      startSimulation(member, c, "record");
    } else {
      // 网页只提示操作。收到机器人 record.start 后才进入录音状态。
      const job = begin(member, "manual");
      job.waitForDevice = true;
    }
  }
  function prepareDraft(member: Member, deviceRequest?: string) {
    if (!isStudent(member.id)) return;
    interruptSimulation();
    const old = jobs.get(member.id);
    if (old && !["manual", "error"].includes(old.phase)) return;
    if (old) finish(old, "cancel");
    const job = begin(member, "generating", deviceRequest);
    job.linked = !!deviceRequest;
    const p = currentProject();
    const c = cues[p?.showStep ?? 0];
    if (!studentCue(c, member.id) || p?.turns?.length) {
      return fail(job, "请在当前发言学生的气泡中使用代笔。");
    }
    // 由网页手动发起时，共用设备的请求编号。未连接设备也能独立展示本地草稿。
    job.linked ||= !!bridge.current?.send({
      kind: "begin",
      memberId: member.id,
      requestId: job.requestId,
    });
    job.clock = window.setTimeout(() => {
      if (!valid(job) || job.phase !== "generating") return;
      job.result = { text: c.text };
      job.phase = "draft";
      if (job.linked)
        bridge.current?.send({
          kind: "ready",
          requestId: job.requestId,
          memberId: member.id,
          text: c.text,
        });
      redraw();
    }, 1200);
  }
  function receive(event: StudentEvent) {
    const { requestId, memberId, text } = event;
    const p = currentProject();
    const member = p?.slots.find((m) => m?.id === memberId);
    if (
      !p ||
      !member ||
      !isStudent(memberId) ||
      completed.has(requestId) ||
      p.messages.some((m) => m.id === requestId) ||
      p.turns?.some((t) => t.id === requestId)
    )
      return;
    if (
      ["recording", "transcribing", "generate", "draft"].includes(event.event)
    )
      interruptSimulation();
    let job = jobs.get(memberId);
    if (event.event === "generate") {
      if (job?.requestId === requestId) {
        if (job.phase === "draft" && job.result)
          bridge.current?.send({
            kind: "ready",
            memberId,
            requestId,
            text: job.result.text,
          });
        return;
      }
      if (job) finish(job, "cancel");
      prepareDraft(member, requestId);
      return;
    }
    if (
      event.event === "draft" ||
      event.event === "recording" ||
      event.event === "transcribing"
    ) {
      if (job?.requestId !== requestId) {
        if (job) finish(job, "cancel");
        job = begin(member, event.event, requestId);
      }
      job.linked = true;
      job.phase = event.event;
      if (event.event === "draft") {
        const current = cues[p.showStep ?? 0];
        if (!studentCue(current, memberId) || current.text !== text)
          return fail(job, "设备草稿与当前剧本不符，请重新起草。");
        job.result = { text };
      }
      if (event.event === "recording") job.startedAt ??= Date.now();
      redraw();
      return;
    }
    if (!job || job.requestId !== requestId || !valid(job)) return;
    if (event.event === "sent" && text)
      submit(job, text, job.phase === "draft" ? "agent" : "voice", "device");
    if (event.event === "cancelled") cancel(job);
    if (event.event === "error") fail(job, text);
  }

  useLayoutEffect(() => {
    playing.current = null;
    for (const job of jobs.values()) finish(job, "cancel");

    redraw();
  }, [project?.id, project?.activeTopicId]);

  useLayoutEffect(() => {
    for (const job of jobs.values()) if (!valid(job)) finish(job, "cancel");
    if (
      playing.current &&
      !project?.slots.some((m) => m?.id === playing.current?.author.id)
    ) {
      playing.current = null;
      redraw();
    }
    bridge.current?.bind();
  }, [project?.id, project?.activeTopicId, project?.slots]);
  const activeMessage = playing.current;
  useEffect(() => {
    if (!activeMessage) return;
    let left = speechDuration(activeMessage.text);
    let deadline = 0;
    let timer: number;
    function start() {
      deadline = performance.now() + left;
      timer = window.setTimeout(() => {
        if (playing.current === activeMessage) dismiss();
      }, left);
    }
    const clock = {
      paused: false,
      pause() {
        clearTimeout(timer);
        if (clock.paused) return;
        left = Math.max(0, deadline - performance.now());
        clock.paused = true;
        redraw();
      },
      resume() {
        if (!clock.paused) return;
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          clock.paused = false;
          start();
          redraw();
        }, readingTimes.resume);
      },
    };
    playback.current = clock;
    start();
    return () => {
      clearTimeout(timer);
      playback.current = null;
    };
  }, [activeMessage]);
  // 舞台动作和已发言的阅读时钟分开。按空格只冻结模拟，不耽误真实录音。
  function nextAction(job: Job) {
    const run = job.simulation;
    if (!run || !valid(job)) return;
    const p = currentProject()!;
    if (cues[p.showStep ?? 0] !== run.cue || p.turns?.length || playing.current)
      return finish(job);
    if (job.phase === "recording") run.recorded = elapsedMs(run);
    run.started = run.elapsed = 0;
    const next = run.steps[++run.index];
    if (!next) {
      submit(job, run.cue.text, "agent");
      return;
    }
    job.phase = next[0];
    if (job.phase === "draft") job.result = { text: run.cue.text };
    redraw();
  }

  const frozen =
    held || loading || blocked || !!activeMessage || !!first || recording;
  useLayoutEffect(() => {
    const run = running?.simulation;
    if (!running || !run || frozen || !valid(running)) return;
    const index = run.index;
    run.started = performance.now();
    const timer = window.setTimeout(
      () => {
        if (run.index === index) nextAction(running);
      },
      Math.max(0, run.steps[index][1] - run.elapsed),
    );
    return () => {
      clearTimeout(timer);
      if (index === run.index) {
        run.elapsed = elapsedMs(run);
        run.started = 0;
      }
    };
  }, [running, running?.phase, frozen, n, restore]);

  const cueJob = cue && jobs.get(cue.id);
  useEffect(() => {
    if (loading || blocked || !project || playing.current) return;
    if (first?.post) {
      commit(first.post);
      return;
    }
    if (
      !cue ||
      cue.role === "human" ||
      held ||
      recording ||
      running ||
      cueJob ||
      project.offCue
    )
      return;
    const timer = setTimeout(
      () => {
        const now = currentProject();
        if (
          now?.id !== project.id ||
          now.activeTopicId !== project.activeTopicId ||
          now.showStep !== project.showStep ||
          now.offCue ||
          now.turns?.length ||
          jobs.has(cue.id)
        )
          return;
        readLine();
      },
      fast ? 400 : turnGapMs(project.messages.at(-1)?.text ?? ""),
    );
    return () => clearTimeout(timer);
  }, [
    activeMessage,
    project?.id,
    project?.activeTopicId,
    first?.id,
    cueJob,
    running,
    n,
    held,
    fast,
    recording,
    loading,
    blocked,
    restore,
    project?.offCue,
  ]);
  useLayoutEffect(() => {
    if (DEMO_ONLY || mode !== "device" || !project) return;
    const connection = connectDeviceBridge(
      discussion,
      receive,
      () => {
        setDevices("offline");
        // 断线时释放录音，允许重试或回到模拟模式，迟到的识别结果由 requestId 去重。
        for (const job of jobs.values()) {
          if (
            job.linked &&
            (job.phase === "recording" || job.phase === "transcribing")
          )
            fail(job, "机器人服务连接中断。");
        }
      },
      setDevices,
    );
    bridge.current = connection;
    return () => {
      connection.close();
      bridge.current = null;
    };
  }, [mode, !!project]);
  const modeLocked =
    !!playing.current ||
    !!first ||
    recording ||
    !!running ||
    loading ||
    blocked;
  function changeMode(value: PlaybackMode) {
    if (DEMO_ONLY || modeLocked || value === mode) return;
    for (const job of jobs.values()) {
      if (job.phase === "error" || job.waitForDevice) finish(job, "cancel");
    }
    setDevices(null);
    setMode(value);
  }
  useEffect(
    () => () => {
      for (const job of jobs.values()) clearTimeout(job.clock);
      jobs.clear();
    },
    [],
  );

  return {
    mode,
    modeLocked,
    changeMode,
    devices,
    jobs,
    n,
    cue,
    held,
    hold,
    fast,
    speed,
    readLine,
    locate,
    reset,
    recording,
    running,
    frozen,
    awaitingVoice,
    stopSimulation(job: Job) {
      if (job.phase === "recording" && !frozen) nextAction(job);
    },
    busy: !!playing.current || !!first || recording,
    dismiss,
    restore,
    blocked: blocked || loading,
    playing: playing.current,
    paused: !!playing.current && !!playback.current?.paused,
    pause: () => playback.current?.pause(),
    resume: () => playback.current?.resume(),
    record,
    turn: playing.current ? undefined : first,
    edit,
    cancel,
    closeComposer(member: Member) {
      const job = jobs.get(member.id);
      if (job && (job.phase === "manual" || job.phase === "error"))
        finish(job, "cancel");
    },
    ask: (member: Member) => prepareDraft(member),
    focus(member: Member) {
      if (!isStudent(member.id)) return;
      takeOver(member);
    },
    confirm(job: Job) {
      if (job.phase !== "draft" || !job.result || !valid(job)) return;
      if (job.simulation) {
        if (!frozen) nextAction(job);
      } else submit(job, job.result.text, "agent");
    },
    send(member: Member) {
      const job = jobs.get(member.id);
      if (!isStudent(member.id)) return;
      if (job && job.phase !== "manual" && job.phase !== "error") return;
      const text = currentProject()?.drafts?.[member.id]?.text;
      if (text?.trim()) submit(job ?? begin(member, "manual"), text, "manual");
    },
  };
}
export type Discussion = ReturnType<typeof useDiscussion>;
