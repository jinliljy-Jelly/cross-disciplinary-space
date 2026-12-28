import {automaticCue,parseScript} from "./teaching/cues";
import script from "./teaching/mars.md?raw";
import {appendSpeech} from "./teaching/mars";
import {answer,respond} from "./teaching/live";
import {speechDuration,turnGapMs} from "./teaching/speech";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Mode, type ReplyResult } from "./ai";
import { recordSpeech } from "./devices/recordSpeech";
import { readingTimes } from "./useReading";
import { DEMO_ONLY } from "./config";
import {
  uid,
  type Member,
  type Message,
  type Project,
  type RoleDraft,
  type Turn,
} from "./contracts";
import { isStudent } from "./memberLibrary";
import { useStore } from "./store";
import { connectDeviceBridge, type StudentEvent } from "./devices/bridge";
import {
  addressedTo,
  commitTurn,
  enqueue,
  opening,
  prepareReply,
  setDraft,
} from "./turns";

const cues=parseScript(script);
type Phase =
  | "countdown"
  | "thinking"
  | "manual"
  | "error"
  | "waiting"
  | "generating"
  | "draft"
  | "recording"
  | "transcribing";
export interface Job {
  requestId: string;
  member: Member;
  projectId: string;
  topicId: string;
  turn?: Turn;
  phase: Phase;
  controller: AbortController;
  linked?: boolean;
  deviceDraft?: boolean;
  result?: ReplyResult;
  pending?: Promise<ReplyResult>;
  startedAt?: number;
  stop?: () => void;
  browserMic?: boolean;
  seconds?: number;
  clock?: number;
  error?: string;
  retry?: "auto" | "draft";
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
      p?.slots.flatMap((m) =>
        m && isStudent(m.id) ? [m.id] : [],
      ) ?? [],
  };
}
const isAuto = (job: Job) =>
  job.phase === "countdown" || job.phase === "thinking";
function dispose(job: Job) {
  clearInterval(job.clock);
  job.controller.abort();
}

export function useDiscussion(
  project: Project | undefined,
  mode: Mode,
  loading: boolean,
  readingSource=false,
) {
  const bridge = useRef<ReturnType<typeof connectDeviceBridge> | null>(null);
  const jobs = useRef(new Map<string, Job>()).current;
  const completed = useRef(new Set<string>()).current;
  const focused = useRef(new Set<string>()).current;
  const [, refresh] = useState(0);
  const playing = useRef<Message | null>(null);
  const playback = useRef<{ pause(): void; resume(): void; paused: boolean } | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const redraw = () => refresh((n) => n + 1);
  const [online,setOnline]=useState<Record<string,boolean>>({});
  const present=(id:string)=>DEMO_ONLY || !isStudent(id) || !!online[id];
  const scripted=project?.showStep!==undefined;
  const managed=scripted||mode==="live";
  const live=useRef<AbortController|null>(null);
  const [prepared,prepare]=useState<Message[]>([]);
  const [notice,notify]=useState("");
  const first = project?.turns?.[0];
  const receiving=[...jobs.values()].some(j=>!["manual","error"].includes(j.phase));
  function publish(p:Project,m:Message){
    const next=appendSpeech(p,m,cues);
    if(scripted && next.showStep!==p.showStep)
      for(const j of jobs.values())if(j.phase==="draft" || j.phase==="waiting")finish(j,"cancel");
    playing.current=next.messages.at(-1)!;
    useStore.getState().patch(p.id,()=>next);
    if(scripted && p.showStep===next.showStep && cues[p.showStep!]?.human)
      notify("发言已记录，未匹配到当前话题，请由对应同学补充。");
    else notify("");
    redraw();
  }
  async function plan(p:Project,m:Message){
    live.current?.abort();
    const task=new AbortController();
    live.current=task;
    prepare([]);
    try {
      for await(const reply of respond({...p,slots:p.slots.map(m=>m && present(m.id)?m:null),messages:[...p.messages,m]},m,task.signal)){
        if(task.signal.aborted)return;
        prepare(q=>[...q,reply]);
      }
    }catch(e){if(!task.signal.aborted)notify(e instanceof Error?e.message:"生成回复失败")}
  }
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
      controller: new AbortController(),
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
    dispose(job);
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
    const retry = isAuto(job)
      ? "auto"
      : job.phase === "recording" || job.phase === "transcribing"
        ? undefined
        : "draft";
    finish(job, "cancel");
    const failed = begin(job.member, "error");
    failed.retry = retry;
    const message = error instanceof Error ? error.message : String(error);
    failed.error = retry ? message : message + " 请重新录音，或输入文字。";
  }
  function play(turn: Turn, message: Message) {
    const p = currentProject();
    if (!p || playing.current) return;
    if(managed && turn.post){
      publish(p,message);
      if(!scripted)void plan(p,message);
      return;
    }
    const next = commitTurn(p, turn, message);
    if (next === p) return;
    playing.current = next.messages.at(-1)!;
    useStore.getState().patch(p.id, () => next);
    redraw();
  }
  function submit(
    job: Job,
    text: string,
    source: NonNullable<Message["source"]>,
    channel: NonNullable<Message["channel"]> = "web",
  ) {
    if (!valid(job) || !text.trim()) return;
    const p = currentProject()!;
    const id = job.member.id;
    if (!isStudent(id) && (source !== "agent" || text !== job.result?.text)) return;
    if(source==="agent" && job.deviceDraft && channel!=="device")return;
    if(source==="agent" && scripted && cues[p.showStep!]?.text!==text.trim()){
      finish(job,"cancel");
      notify("讨论已推进，原草稿已取消。");
      return;
    }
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
    focused.delete(id);
    finish(job, source === "agent" && channel==="web" ? "confirm" : undefined);
    const turn = currentTurn();
    if (turn?.memberId === id && !turn.post) play(turn, message);
    else useStore.getState().patch(p.id, (now) => enqueue(now, message));
  }
  function accept(job: Job) {
    if (!valid(job) || !isAuto(job)) return;
    clearInterval(job.clock);
    job.phase = "thinking";
    if (job.result) submit(job, job.result.text, "agent");
    else redraw();
  }
  function generate(job: Job) {
    job.pending ??= prepareReply(
      currentProject()!,
      job.member.id,
      modeRef.current,
      job.controller.signal,
      job.turn,
    );
    const request = job.pending;
    request.then(
      (result) => {
        if (!valid(job) || request !== job.pending) return;
        job.result = result;
        if (job.phase === "thinking") accept(job);
        else if (job.phase === "generating") {
          job.phase = "draft";
          if (job.linked)
            bridge.current?.send({
              kind: "ready",
              requestId: job.requestId,
              memberId: job.member.id,
              text: result.text,
            });
          redraw();
        }
      },
      (error) => fail(job, error),
    );
  }
  function startAuto(member: Member) {
    const turn = currentTurn();
    if (turn?.memberId !== member.id || turn.post) return;
    const previous = jobs.get(member.id);
    if (previous) finish(previous, "cancel");
    focused.delete(member.id);
    if (!isStudent(member.id) || turn.kind === "explain") {
      generate(begin(member, "thinking"));
      return;
    }
    const job = begin(member, "countdown");
    job.seconds = 3;
    const until = Date.now() + 3000;
    job.clock = window.setInterval(() => {
      if (!valid(job) || !isAuto(job)) {
        clearInterval(job.clock);
        return;
      }
      const seconds = Math.ceil((until - Date.now()) / 1000);
      if (seconds <= 0) accept(job);
      else if (seconds !== job.seconds) {
        job.seconds = seconds;
        redraw();
      }
    }, 100);
    generate(job);
  }
  function takeOver(member: Member) {
    const job = jobs.get(member.id);
    if (job && (isAuto(job) || job.phase === "error")) finish(job, "cancel");
    if (!jobs.has(member.id) && currentTurn()?.memberId === member.id)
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
    if (currentTurn()?.memberId !== job.member.id) return;
    if (isStudent(job.member.id)) begin(job.member, "manual");
    else startAuto(job.member);
  }
  async function record(member: Member) {
    if (DEMO_ONLY || !isStudent(member.id) || !currentProject()?.slots.includes(member) ||
        [...jobs.values()].some((j) => j.browserMic && j.phase === "recording")) return;
    const previous = jobs.get(member.id);
    if (previous) {
      if (!["error", "countdown", "thinking", "draft", "manual"].includes(previous.phase)) return;
      finish(previous, "cancel");
    }
    const job = begin(member, "recording");
    job.browserMic = true;
    try {
      const text = await recordSpeech(job.controller.signal, (stop) => {
        job.stop = stop;
        job.startedAt = Date.now();
        redraw();
      }, () => {
        job.phase = "transcribing";
        redraw();
      });
      submit(job, text, "voice");
    } catch (err) {
      fail(job, err instanceof DOMException && err.name === "NotAllowedError"
        ? "麦克风权限未开启。" : err);
    }
  }
  function prepareDraft(member: Member, deviceRequest?: string) {
    if (!isStudent(member.id)) return;
    let job = jobs.get(member.id);
    if (job && isAuto(job)) {
      // 预生成请求转为主动起草，只更改提交策略，不重复调用 AI。
      clearInterval(job.clock);
      job.phase = "waiting";
      job.requestId = deviceRequest ?? job.requestId;
    } else {
      if (job && !["manual", "error"].includes(job.phase)) return;
      if (job) finish(job, "cancel");
      job = begin(member, "waiting", deviceRequest);
    }
    job.deviceDraft=!!deviceRequest;
    job.linked =
      !!deviceRequest ||
      !!bridge.current?.send({
        kind: "begin",
        memberId: member.id,
        requestId: job.requestId,
      });
    if(scripted && job.linked)job.deviceDraft=true;
    if (deviceRequest || !job.linked) generateDraft(job);
    redraw();
  }
  async function generateDraft(job: Job) {
    if(managed){
      job.phase="generating";redraw();
      const p=currentProject()!;
      const cue=cues[p.showStep??0];
      try{
        if(scripted && cue?.id!==job.member.id){
          finish(job,"cancel");
          notify(cue?"当前未轮到该成员发言。":"本轮讨论已结束。");
          return;
        }
        const text=scripted?cue.text:(await answer(p,job.member,"",job.controller.signal,true)).text;
        if(!valid(job))return;
        job.result={text};
        if(job.linked)bridge.current?.send({kind:"ready",memberId:job.member.id,requestId:job.requestId,text});
        job.phase="draft";
        if(job.deviceDraft)job.clock=window.setTimeout(()=>{
          if(valid(job) && job.phase==="draft"){
            finish(job,"cancel");
            notify("草稿确认超时，可重新点击 Agent。");
          }
        },90000);
        redraw();
      }catch(e){fail(job,e)}
      return;
    }
    job.phase = "generating";
    generate(job);
    redraw();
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
    let job = jobs.get(memberId);
    if (event.event === "generate") {
      if (job?.requestId === requestId) {
        if (job.phase === "waiting") generateDraft(job);
        else if (job.phase === "draft" && job.result)
          bridge.current?.send({
            kind: "ready",
            memberId,
            requestId,
            text: job.result.text,
          });
        return;
      }
      if (job?.phase === "waiting") finish(job);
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
        job.deviceDraft=event.event==="draft";
      }
      job.linked = true;
      job.phase = event.event;
      if (event.event === "draft" && text) job.result = { ...job.result, text };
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
    focused.clear();
    for (const job of jobs.values()) finish(job, "cancel");
    prepare([]);notify("");
    if (project && !project.opened && !managed)
      useStore.getState().patch(project.id, opening);
    redraw();
    return ()=>live.current?.abort();
  }, [project?.id, project?.activeTopicId, project?.slots]);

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
  const heldBySource=useRef(false);
  useLayoutEffect(()=>{
    heldBySource.current=readingSource;
    if(readingSource)playback.current?.pause();
    else playback.current?.resume();
  },[readingSource]);
  useEffect(() => {
    if (!activeMessage) return;
    let left = managed?speechDuration([activeMessage.text]):Math.min(7000, Math.max(3000, activeMessage.text.length * 65));
    let deadline = 0;
    let timer: number;
    function start() {
      deadline = performance.now() + left;
      timer = window.setTimeout(() => {
        if (playing.current === activeMessage) {
          playing.current = null;
          redraw();
        }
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
          if(heldBySource.current)return;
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
  // Both paths wait for playback to finish. Incoming voice/text takes precedence.
  useEffect(()=>{
    if(!managed||!project||loading||activeMessage||first||receiving)return;
    const cue=cues[project.showStep??0];
    if(scripted?!automaticCue(cue):!prepared.length)return;
    if(scripted && cue && !present(cue.id))return;
    if(!scripted && prepared[0] && !present(prepared[0].author.id)){
      prepare(q=>q.slice(1));return;
    }
    const timer=setTimeout(()=>{
      const p=currentProject();
      if(!p||p.id!==project.id||p.activeTopicId!==project.activeTopicId||p.turns?.length||
        playing.current||p.showStep!==project.showStep||p.slots!==project.slots)return;
      if(scripted){
        const author=p.slots.find(m=>m?.id===cue.id);
        if(author && !isStudent(author.id) && automaticCue(cue))publish(p,{id:uid(),author,text:cue.text,kind:"statement",source:"agent",autoReply:true});
      }else{
        publish(p,prepared[0]);prepare(q=>q.slice(1));
      }
    },turnGapMs(project.messages.at(-1)?.text??""));
    return ()=>clearTimeout(timer);
  },[managed,scripted,project?.id,project?.activeTopicId,project?.slots,project?.showStep,
      first,activeMessage,receiving,loading,prepared[0],online]);
  useEffect(() => {
    if (
      loading ||
      !project ||
      !first ||
      playing.current ||
      currentTurn()?.id !== first.id
    )
      return;
    const member = project.slots.find((m) => m?.id === first.memberId);
    if (!member) {
      useStore
        .getState()
        .patch(project.id, (p) => ({
          ...p,
          turns: p.turns?.filter((t) => t.id !== first.id),
        }));
      return;
    }
    if (first.post) {
      play(first, first.post);
      return;
    }
    const job = jobs.get(member.id);
    if (job) {
      job.turn = first;
      redraw();
      return;
    }
    if (first.kind === "explain") { startAuto(member); return; }
    const draft = project.drafts?.[member.id];
    if (
      isStudent(member.id) &&
      (draft?.text || draft?.reference || draft?.targetId || draft?.response || focused.has(member.id))
    )
      begin(member, "manual");
    else startAuto(member);
  }, [
    first?.id,
    activeMessage,
    project?.id,
    project?.slots,
    project?.activeTopicId,
    loading,
  ]);
  useEffect(() => {
    if (DEMO_ONLY || !project) return;
    bridge.current = connectDeviceBridge(discussion, receive, () => {
      setOnline({});
      for (const job of jobs.values())
        if (job.phase === "waiting" && valid(job)) generateDraft(job);
    },status=>setOnline(status.online));
    return () => {
      bridge.current?.close();
      bridge.current = null;
    };
  }, [!!project]);
  useEffect(
    () => () => {
      for (const job of jobs.values()) dispose(job);
      jobs.clear();
    },
    [],
  );

  return {
    draftHint: scripted && !activeMessage && !first && !receiving &&
      cues[project!.showStep!] && !cues[project!.showStep!].human && !automaticCue(cues[project!.showStep!])
        ? (cues[project!.showStep!].id==="chen"?"A 同学":"Pluto")+" · 请在机器人上点击 Agent" : "",
    jobs,present,notice,clearNotice:()=>notify(""),
    playing: playing.current,
    paused: !!playing.current && !!playback.current?.paused,
    pause: () => playback.current?.pause(),
    resume: () => playback.current?.resume(),
    record,
    turn: playing.current ? undefined : first,
    edit,
    cancel,
    ask: (member: Member) => prepareDraft(member),
    focus(member: Member) {
      if (!isStudent(member.id)) return;
      focused.add(member.id);
      takeOver(member);
    },
    blur(member: Member) {
      focused.delete(member.id);
    },
    retry(job: Job) {
      if (job.retry === "auto") startAuto(job.member);
      else if (job.retry === "draft") prepareDraft(job.member);
    },
    confirm(job: Job) {
      if (!job.deviceDraft && job.phase === "draft" && job.result)
        submit(job, job.result.text, "agent");
    },
    send(member: Member) {
      const job = jobs.get(member.id);
      if (job && isAuto(job)) return accept(job);
      if (!isStudent(member.id)) return;
      if (job && job.phase !== "manual" && job.phase !== "error") return;
      const text = currentProject()?.drafts?.[member.id]?.text;
      if (text?.trim()) submit(job ?? begin(member, "manual"), text, "manual");
      else if (job?.turn) startAuto(member);
    },
  };
}
export type Discussion = ReturnType<typeof useDiscussion>;
