import {cues,newShow} from "../showData";
import {matches} from "../teaching/cues";
import {speechDuration,turnGapMs} from "../teaching/speech";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Mode, type ReplyResult } from "../ai";
import { recordSpeech } from "../devices/recordSpeech";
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
import { connectDeviceBridge, type StudentEvent } from "../devices/bridge";
import {
  addressedTo,
  commitTurn,
  enqueue,
  opening,
  prepareReply,
  setDraft,
} from "../turns";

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
  const [held,hold]=useState(false);
  const [fast,speed]=useState(false);
  const n=project?.showStep??0;
  const cue=cues[n];
  const recording=[...jobs.values()].some(j=>j.phase!=="error" && j.phase!=="manual");
  function commit(message:Message, scripted=false){
    const p=currentProject();
    if(!p || playing.current)return;
    const k=p.showStep??0,c=cues[k];
    const ok=c && (scripted || matches(c,message.author.id,message.text) ||
      (message.source==="agent"&&c.id===message.author.id&&c.text===message.text));
    const posted={...message,turnId:message.id,scriptCue:ok?k+1:undefined};
    playing.current=posted;
    useStore.getState().patch(p.id,x=>({...x,
      messages:[...x.messages,posted],turns:x.turns?.filter(t=>t.id!==message.id),
      showStep:ok?k+1:k,offCue:!!c&&!ok}));
    redraw();
  }
  function readLine(){
    const p=currentProject();
    if(!p||playing.current||p.turns?.length)return;
    const c=cues[p.showStep??0],author=p.slots.find(m=>m?.id===c?.id);
    if(!author||!c)return;
    commit({id:uid(),author:{...author},kind:"statement",text:c.text,source:"agent"},true);
  }
  function locate(k:number){
    const p=currentProject();
    if(!p||playing.current||p.turns?.length||recording)return;
    useStore.getState().patch(p.id,x=>({...x,showStep:k,offCue:false}));
  }
  function reset(){
    const p=currentProject();
    if(!p||!confirm("清空本轮发言和纪要，重新开始脚本演示？"))return;
    for(const j of jobs.values())finish(j,"cancel");
    playing.current=null;
    hold(false);
    useStore.getState().patch(p.id,()=>({...newShow(),id:p.id,activeTopicId:uid()}));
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
    finish(job, source === "agent" ? "confirm" : undefined);
    useStore.getState().patch(p.id,now=>enqueue(now,message));
  }
  function startAuto(member:Member){prepareDraft(member)}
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
  function prepareDraft(member: Member,deviceRequest?:string){
    if(!isStudent(member.id))return;
    const old=jobs.get(member.id);
    if(old && !["manual","error","waiting"].includes(old.phase))return;
    if(old)finish(old,"cancel");
    const job=begin(member,"waiting",deviceRequest);
    job.linked=!!deviceRequest;
    generateDraft(job);
  }
  function generateDraft(job:Job){
    const p=currentProject();
    const c=cues[p?.showStep??0];
    if(!c||job.member.id!==c.id||p?.turns?.length)
      return fail(job,"请在该角色的发言轮次使用代笔。");
    job.result={text:c.text};
    if(job.linked)bridge.current?.send({kind:"ready",requestId:job.requestId,memberId:job.member.id,text:c.text});
    submit(job,c.text,"agent",job.linked?"device":"web");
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
    let left = speechDuration([activeMessage.text]);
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
  useEffect(()=>{
    if(loading||!project||playing.current)return;
    if(first?.post){commit(first.post);return}
    if(!cue||cue.human||held||recording||project.offCue)return;
    const timer=setTimeout(()=>{
      const now=currentProject();
      if(now?.id!==project.id||now.activeTopicId!==project.activeTopicId||
         now.showStep!==project.showStep||now.offCue||now.turns?.length||
         [...jobs.values()].some(j=>j.phase==="recording"||j.phase==="transcribing"))return;
      readLine();
    },fast?400:turnGapMs(project.messages.at(-1)?.text??""));
    return ()=>clearTimeout(timer);
  },[activeMessage,project?.id,project?.activeTopicId,first?.id,n,held,fast,recording,loading,project?.offCue]);
  useEffect(() => {
    if (DEMO_ONLY || !project) return;
    bridge.current = connectDeviceBridge(discussion, receive, () => {
      for (const job of jobs.values())
        if (job.phase === "waiting" && valid(job)) generateDraft(job);
    });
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
    jobs,n,cue,held,hold,fast,speed,readLine,locate,reset,recording,
    busy:!!playing.current||!!first||recording,
    dismiss(){playing.current=null;redraw()},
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
      if (job.phase === "draft" && job.result)
        submit(job, job.result.text, "agent");
    },
    send(member: Member) {
      const job = jobs.get(member.id);
      if (job && isAuto(job)) return;
      if (!isStudent(member.id)) return;
      if (job && job.phase !== "manual" && job.phase !== "error") return;
      const text = currentProject()?.drafts?.[member.id]?.text;
      if (text?.trim()) submit(job ?? begin(member, "manual"), text, "manual");
      else if (job?.turn) startAuto(member);
    },
  };
}
export type Discussion = ReturnType<typeof useDiscussion>;
