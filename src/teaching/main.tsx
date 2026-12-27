import { ReadingHeader, useReading } from "../useReading";
import { allowAutoMention, filterAutoMention } from "./autoMention";
import { turnGapMs } from "./speech";
import { planTurn, recentForDispatch, needsHuman, prepareDuringSpeech } from "./discussion";
import { Composer } from "../scene/Composer";
import type { SceneSpec } from "../scene/spec";
import { DEMO_ONLY } from "../config";
import { memberMemory, useStudentSpeech } from "./devices/useStudentSpeech";
import { StudentPanel } from "./StudentPanel";
import { CoreModel } from "../CoreModel";
import { presets, type ThemeChoice } from "../themes";
import { MemberSummaryBubble } from "./MemberSummaryBubble";
import { LibraryPanel } from "./LibraryPanel";
import { buildMemory } from "./memory";
import { PERSONAL_IDS } from "../memberLibrary";
import { SpeechBubble, type Playback } from "./SpeechBubble";
import { projectTopics, selectTopic, appendTopic, libraryKey } from "./contracts";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Room } from "../Room";
import { editableProjectName, pendingSaves, unusedDemo, useStore } from "./store";
import { clearRecords, downloadRecords } from "./records";
import {
  createProject,
  replaceMember,
  responders,
  roster,
  messageSource,
  uid,
  type Citation,
  type LibraryRecord,
  type Member,
  type Message,
  type MessageSource,
} from "./contracts";
import { reply, dispatchTurn, localSummary, requestAI, type Mode } from "./ai";
import "./style.css";
function App() {
  const [topicMenu, setTopicMenu] = useState(false);
  const [newTopic, setNewTopic] = useState(false);
  const [topicTitle, setTopicTitle] = useState("");
  const topicArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!topicArea.current?.contains(e.target as Node)) setTopicMenu(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTopicMenu(false);
        setNewTopic(false);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  }, []);
  const [projectMenu, setProjectMenu] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const [projectAction, setProjectAction] = useState<{
    id: string;
    kind: "delete";
  } | null>(null);
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>("mars-dome");
  const [generating, setGenerating] = useState(false);
  const [composing, setComposing] = useState(false);
  const [sceneError, setSceneError] = useState("");
  const [sceneDescription, setSceneDescription] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    if (!projectMenu) return;
    const close = () => setProjectMenu(null);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [projectMenu]);
  const [trial, setTrial] = useState(() => new URLSearchParams(location.search).get("screen") === "trial");
  const s = useStore();
  const p = s.projects.find((p) => p.id === s.active);
  const [summaryPinned, pinSummary] = useState(false);
  const [domePreviewId, setDomePreviewId] = useState<string | null>(null);
  const [entered, setEntered] = useState(DEMO_ONLY);
  const needsQuestion = !entered || !p?.topic.trim();
  const [menu, setMenu] = useState(false),
    [create, setCreate] = useState(false),
    [name, setName] = useState(""),
    [topic, setTopic] = useState(""),
    [manage, setManage] = useState<number | null>(null),
    [records, setRecords] = useState(false),
    [libOpen, setLibOpen] = useState(false),
    [libMember, setLibMember] = useState("chen"),
    [saveState, setSaveState] = useState<"" | "saved" | "dup" | "fail">(""),
    [playback, setPlayback] = useState<Playback | null>(null),
    [reference, setReference] = useState(""),
    [mode, setMode] = useState<Mode>(DEMO_ONLY ? "offline" : "live"),
    [busy, setBusy] = useState(false),
    [speaker, setSpeaker] = useState(""),
    [thinking, setThinking] = useState(false),
    [error, setError] = useState(""),
    [hover, setHover] = useState<string | null>(null),
    [loading, setLoading] = useState("正在布置讨论空间…"),
    [discipline, setDiscipline] = useState("建筑学");
  const suggestedDescription = (
    "为“" +
    (name.trim() || "当前项目") +
    "”设计一个主题场景，围绕“" +
    (topic.trim() || "项目的核心讨论问题") +
    "”，突出相关的核心展示物、环境氛围与配色。"
  ).slice(0, 600);
  const descriptionText = sceneDescription ?? suggestedDescription;
  const failed = useRef<{
    id: string;
    text: string;
    ref?: string;
    source: MessageSource;
    speakerId?: string;
  } | null>(null);
  // P8：项目 id → 当前这一轮的 AbortController，真人插话时用它中止上一轮
  const [dialogue, setDialogue] = useState("检测中");
  useEffect(() => {
    if (DEMO_ONLY || mode !== "live" || !import.meta.env.VITE_BRANCH_TAG) return;
    const controller = new AbortController();
    async function check() {
      try {
        const r = await fetch("/api/v1/health", { cache: "no-store", signal: controller.signal });
        const data = await r.json();
        if (!r.ok || !data.ok) throw Error();
        if (!controller.signal.aborted) setDialogue(data.dialogue === "P9.4" ?
          (data.configured ? "教学 P9.4" : "P9.4 未配置模型") : "后端版本不匹配，请重启");
      } catch {
        if (!controller.signal.aborted) setDialogue("后端未连接");
      }
    }
    void check();
    const timer = window.setInterval(check, 20000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [mode]);
  const running = useRef(new Map<string, AbortController>());
  const displayQueue = useRef({ tail: Promise.resolve(), nextAI: 0 });
  const active = useRef(s.active);
  active.current = s.active;
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(() => {
    void s.init();
  }, []);
  useEffect(() => {
    pinSummary(false);
    displayQueue.current = { tail: Promise.resolve(), nextAI: 0 };
    setTopicMenu(false);
    setNewTopic(false);
    setHover(null);
    setSpeaker("");
    setPlayback(null);
    setThinking(false);
    setReference("");
    setRecords(false);
    setManage(null);
    setError("");
    failed.current = null;
    setBusy(running.current.has(s.active));
    clearTimeout(hoverTimer.current);
  }, [s.active, p?.activeTopicId]);
  // 页面切换或成员离席时也要释放等待中的发言队列。
  useEffect(() => playback?.finish, [playback]);
  useEffect(() => {
    if (playback && !p?.slots.some((m) => m?.id === speaker)) playback.finish();
  }, [playback, speaker, p?.slots]);

  const summarizingJobs = useRef(new Set<string>());
  const speech = useStudentSpeech(needsQuestion ? undefined : p, mode, (message) => {
    // P8：机器人 / 学生面板发来的内容直接进入对话，由调度决定谁接话。
    // 消息已由 useStudentSpeech 写入 store，这里只负责触发这一轮，
    // 所以用 speakerId 指明是谁说的，round() 不再重复入库。
    const id = active.current;
    void round(id, message.text, undefined, message.source ?? "human", message.author.id);
    // 若正在自动讨论，轮次结束后统一整理，避免每条发言重复请求。
    if (!running.current.has(id)) void summarizeStudent(id);
    else studentUpdates.current.add(id);
  });
  const reading = useReading(
    JSON.stringify([trial,p?.id,p?.activeTopicId]), -1,
    !trial || records || menu || create || composing || manage !== null, "",
  );
  const card = reading.card;
  function switchInterface() {
    const url = new URL(location.href);
    if (trial) url.searchParams.delete("screen");
    else url.searchParams.set("screen","trial");
    window.history.replaceState(null, "", url);
    clearTimeout(hoverTimer.current);
    setHover(null);
    pinSummary(false);
    setLibOpen(false);
    setMenu(false);
    setTrial(!trial);
  }
  const studentUpdates = useRef(new Set<string>());
  const [summarizing, setSummarizing] = useState(new Set<string>());
  async function summarizeStudent(id: string) {
    if (summarizingJobs.current.has(id)) {
      studentUpdates.current.add(id);
      return;
    }
    summarizingJobs.current.add(id);
    setSummarizing(new Set(summarizingJobs.current));
    try {
      await summarize(id);
    } catch (err) {
      if (active.current === id) {
        failed.current = null;
        setError("发言已保存，摘要更新失败。" + (err as Error).message);
      }
    } finally {
      summarizingJobs.current.delete(id);
      setSummarizing(new Set(summarizingJobs.current));
      if (!running.current.has(id) && studentUpdates.current.has(id)) void summarizeStudent(id);
    }
  }
  async function summarize(id: string) {
    studentUpdates.current.delete(id);
    const original = snapshot(id);
    if (!original) return;
    const messages = original.messages;
    const ideas = messages
      .filter((m) => m.kind === "statement")
      .map((m) => ({
        id: m.id,
        title: m.text.slice(0, 60),
        sourceMessageIds: [m.id],
        status: "proposed" as const,
      }));
    s.patch(id, (p) => ({
      ...p,
      ideas,
      relations: messages
        .filter((m) => m.reference)
        .map((m) => ({
          source: m.reference!,
          target: m.id,
          type: "supplement" as const,
        })),
    }));
    if (mode === "live") {
      const extracted = await requestAI("ideas", {
        topic: original.topic,
        messages,
      });
      if (snapshot(id)?.messages !== messages) return;
      s.patch(id, (p) => ({
        ...p,
        ideas: extracted.ideas.map(
          (x: { title: string; sourceMessageIds: string[] }) => ({
            id: uid(),
            ...x,
            status: "proposed" as const,
          }),
        ),
      }));
    }
    const summary =
      mode === "offline"
        ? localSummary(messages)
        : await requestAI("summary", { topic: original.topic, messages });
    if (snapshot(id)?.messages === messages)
      s.patch(id, (p) => ({ ...p, summary }));
  }

  // P8：学生 / 机器人的发言改由 round() 统一入库并展示，
  // 原来的 studentQueue 串行播放队列已不再需要。

  function snapshot(id: string) {
    return useStore.getState().projects.find((p) => p.id === id)!;
  }
  // 取消过时的模型请求不应取消已经入库的发言。每条都等上一条末页读完。
  function enqueueSpeech(id: string, memberId: string, content: Omit<Playback, "finish">) {
    if (active.current !== id) return Promise.resolve();
    const queue = displayQueue.current;
    queue.tail = queue.tail.then(async () => {
      if (queue !== displayQueue.current || active.current !== id ||
          !snapshot(id)?.slots.some(m => m?.id === memberId)) return;
      setSpeaker(memberId);
      setThinking(false);
      await new Promise<void>(finish => setPlayback({ ...content, finish }));
      if (queue === displayQueue.current && active.current === id) {
        queue.nextAI = performance.now() + turnGapMs(content.text);
        setSpeaker("");
        setPlayback(null);
      }
    });
    return queue.tail;
  }
  async function show(
    id: string,
    m: Member,
    text: string,
    kind: Message["kind"],
    ref?: string,
    autoMention?: boolean,
    citations?: Citation[],
    source?: MessageSource,
    teaching?: Pick<Message, "mode" | "stage" | "waitForHuman">,
  ) {
    const current = snapshot(id);
    // 用 id 比对而不是对象引用：store 里的 slots 每次 patch 都可能换新对象，
    // 引用比较会误判成员"不在场"而把整条发言丢掉。
    if (!current?.slots.some((x) => x?.id === m.id)) return;
    const message: Message = {
      id: uid(),
      author: { ...m },
      text,
      kind,
      reference: ref,
      ...(autoMention ? { autoMention: true } : {}),
      ...(citations?.length ? { citations } : {}),
      ...(source ? { source } : {}),
      ...teaching,
    };
    s.patch(id, (p) => ({ ...p, messages: [...p.messages, message] }));
    await enqueueSpeech(id, m.id, { text, explanation: kind === "explanation", citations: citations ?? [] });
  }
  /**
   * P8 主流程：一条真人发言 → 调度 → 按需要接话或等待真人 → 达成共识才总结。
   *
   * 与旧 round() 的区别：
   *   - 不再按 responders() 把全组 AI 逐个问一遍，改由 planTurn 决定谁来说
   *   - 真人随时可插话：新发言会中止上一轮
   *   - 没有开场白伪造成真人发言
   */
  async function round(
    id: string,
    text: string,
    ref?: string,
    source: MessageSource = "human",
    speakerId?: string,
    retry = false,
  ) {
    // 真人插话：中止上一轮，让新发言优先
    running.current.get(id)?.abort();
    const controller = new AbortController();
    running.current.set(id, controller);
    const token = controller.signal;

    if (active.current === id) { setBusy(true); setThinking(false); }
    const original = snapshot(id);
    if (!original) return;
    const topic = original.activeTopicId;
    const stillTopic = () => active.current === id && snapshot(id)?.activeTopicId === topic &&
      snapshot(id)?.contextSince === original.contextSince && !token.aborted;

    try {
      // 1) 这句话是谁说的。
      //    - 网页输入框：默认按"我"处理，需要入库并播放
      //    - 机器人 / 学生面板：消息已由 useStudentSpeech 写入 store，
      //      这里只触发这一轮调度，不再重复入库
      const speaker =
        original.slots.find((m): m is Member => !!m && m.id === speakerId) ||
        original.slots.find((m): m is Member => !!m && m.kind === "user");
      const alreadyStored = !!speakerId;
      if (!speaker && !alreadyStored && !retry) {
        const host: Member = { id: "host", name: "主持人", discipline: "通识", profile: "", model: "", kind: "user" };
        const message: Message = { id: uid(), author: host, text, kind: "statement", source, reference: ref };
        s.patch(id, p => ({ ...p, messages: [...p.messages, message] }));
      }
      let display = speaker && !retry
        ? alreadyStored
          ? enqueueSpeech(id, speaker.id, { text, citations: [] })
          : show(id, speaker, text, "statement", ref, false, undefined, source)
        : displayQueue.current.tail;
      const aiMembers = snapshot(id).slots.filter((m): m is Member => !!m && m.kind === "ai");
      if (!aiMembers.length) { await display; return; }
      const history = snapshot(id).messages;
      const lastSpeaker = speaker?.id ?? "host";
      const dispatch = (payload: unknown) => mode === "live"
        ? dispatchTurn(payload, AbortSignal.any([token, AbortSignal.timeout(5500)]))
        : Promise.reject();
      let plan = await planTurn(
        {
          text,
          topic: original.topic,
          candidates: aiMembers,
          lastSpeaker,
          recent: recentForDispatch(history),
        },
        dispatch,
      );
      if (!stillTopic()) return;

      // 下一位可在阅读期间准备，不能抢占当前气泡。
      const queue = [...plan.speakers];
      for (const memberId of queue) {
        if (!stillTopic()) return;
        const member = snapshot(id).slots.find((m): m is Member => !!m && m.id === memberId);
        if (!member) continue;
        const move = plan.moves?.[memberId];
        const playbackQueue = displayQueue.current;
        const afterPause = display.then(async () => {
          const remaining = playbackQueue.nextAI - performance.now();
          if (remaining > 0 && !token.aborted)
            await new Promise<void>(resolve => window.setTimeout(resolve, remaining));
        });
        const result = await prepareDuringSpeech(afterPause, () => reply(
          mode,
          {
            member,
            topic: original.topic,
            text, move, stage: plan.stage,
            messages: snapshot(id).messages,
            explain: false,
            discipline: speaker?.discipline || "通识",
            library: memberMemory(mode, member.id, original),
          },
          token,
        ), () => {
          if (stillTopic() && !speech.hasVoiceInput()) {
            setSpeaker(member.id);
            setThinking(true);
          }
        });
        // 录音开始就让出发言权，不等转写完成才拦截已生成的回复。
        if (!stillTopic() || playbackQueue !== displayQueue.current || speech.hasVoiceInput()) return;

        const allowed = !!speaker &&
          snapshot(id).slots.some((m) => m?.id === speaker.id) &&
          allowAutoMention(snapshot(id).messages, false);
        const output = filterAutoMention(result.text, allowed);
        const waitForHuman = !!plan.waitForHuman || needsHuman(result, move?.mode);
        display = show(
          id,
          member,
          output,
          "statement",
          ref,
          allowed && output.includes("@我"),
          result.citations,
          "ai",
          { mode: move?.mode, stage: plan.stage, waitForHuman },
        );
        if (waitForHuman) { await display; return; }
        if (!result.continueDiscussion && plan.mentioned.length < 2) break;
        // 仅首位明确需要互补观点时复核一次，不让 AI 自行无限接力。
        if (queue.length === 1 && result.continueDiscussion && !plan.converged && !plan.mentioned.length) {
          const next = await planTurn({
            text: output, topic: original.topic, candidates: aiMembers,
            lastSpeaker: memberId, spoken: [lastSpeaker, memberId],
            recent: recentForDispatch(snapshot(id).messages),
          }, dispatch);
          if (!stillTopic()) return;
          if (next.speakers.length) {
            queue.push(next.speakers[0]);
            plan = next;
          }
        }
      }

      await display;
      // 4) 只有调度判断已基本达成共识时才总结（P8 §6.1）
      if (stillTopic() && plan.converged && !studentUpdates.current.has(id)) await summarize(id);
    } catch (e) {
      if (token.aborted) return;
      failed.current = { id, text, ref, source, speakerId };
      if (active.current === id)
        setError((e as Error).message + "。可重试，或切换离线演示。");
    } finally {
      if (running.current.get(id) === controller) running.current.delete(id);
      if (studentUpdates.current.has(id)) void summarizeStudent(id);
      if (active.current === id && !running.current.has(id)) {
        setBusy(false);
        setSpeaker("");
        setPlayback(null);
        setThinking(false);
      }
    }
  }
  // P8：不再伪造开场发言。项目打开时是空讨论，等第一位真人开口；
  // 这里只标记 opened，避免旧数据每次刷新都重复判断。
  useEffect(() => {
    if (p && !p.opened) s.patch(p.id, (p) => ({ ...p, opened: true }));
  }, [p?.id, s.ready]);
  if (!p) return <div className="boot">共构 · 正在打开空间</div>;
  if (needsQuestion) return (
    <div className="scrim" style={{ background: "linear-gradient(135deg, #eee7ff, #f8f5fc 55%, #e2edf9)" }}>
      <form className="modal" style={{ maxWidth: "92vw" }} onSubmit={async (event) => {
        event.preventDefault();
        const title = topicTitle.trim();
        if (!title) return;
        const form = new FormData(event.currentTarget);
        const inputName = String(form.get("projectName") ?? "").trim();
        setDomePreviewId(form.has("previewDome") ? p.id : null);
        const projectName = inputName || Array.from(title.replace(/\s+/g, " ")).slice(0, 24).join("");
        s.patch(p.id, (project) => {
          // 只替换空白项目或从未使用过的旧示例，保留已有讨论及草稿。
          const unusedExample = unusedDemo(project);
          if (project.topic.trim() && !unusedExample)
            return appendTopic({ ...project, name: projectName }, title);
          return {
            ...project, topic: title, name: projectName,
            themeChoice: "mars-dome", themeConfig: presets["mars-dome"],
            summary: { ...project.summary, next: "围绕当前问题提出初步观点" },
          };
        });
        await pendingSaves();
        setTopicTitle("");
        setEntered(true);
      }}>
        <small>共构 · P9.4 教学讨论 · 火星科研穹顶</small>
        <button type="button" onClick={switchInterface}>{trial ? "返回原界面" : "试用新版交互"}</button>
        {p.topic.trim() && !unusedDemo(p) && p.themeChoice !== "mars-dome" &&
          p.sceneSpec?.environment.basePreset !== "mars-dome" && (
            <label style={{display:"flex",alignItems:"center",gap:8}}>
              <input style={{width:"auto"}} type="checkbox" name="previewDome" defaultChecked />
              本次使用火星穹顶，保留项目原场景
            </label>
          )}
        <h2>今天想讨论什么？</h2>
        <label>项目名称
          <input name="projectName" defaultValue={editableProjectName(p)}
            placeholder="选填，留空将使用讨论问题命名" />
        </label>
        <label>讨论问题
          <textarea autoFocus required maxLength={300} value={topicTitle}
            onChange={(event) => setTopicTitle(event.target.value)}
            placeholder="输入一个想和大家一起解决的问题" />
        </label>
        {s.error && <p role="alert">{s.error}</p>}
        <div className="actions">
          <button className="purple" type="submit" disabled={!topicTitle.trim()}>开始讨论</button>
        </div>
      </form>
    </div>
  );
  const panelMember = p.slots.find((m) => m?.id === speech.panel);
  const updating = busy || summarizing.has(p.id);
  const recordsBusy = updating || Object.keys(speech.states).length > 0;
  const me = p.slots.find((m) => m?.kind === "user");
  const current = p.slots.find((m) => m?.id === speaker);
  const idx = p.slots.findIndex((m) => m?.id === speaker);
  // P6：在场个人 Agent 与当前讨论的协作记忆保存状态（实时，随话题切换自动复位）
  const personalIds = p.slots
    .filter((m): m is Member => !!m && PERSONAL_IDS.includes(m.id))
    .map((m) => m.id);
  const librarySaved = s.library.some(
    (x) =>
      libraryKey(x.projectId, x.topicId, x.memberIds) ===
      libraryKey(p.id, p.activeTopicId || "initial", personalIds),
  );
  function updateMember(m: Member | null) {
    try {
      s.patch(p!.id, (p) => replaceMember(p, manage!, m));
      setManage(null);
      setHover(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function send() {
    // P8：真人随时可插话，不再被 busy 挡住；round() 会中止上一轮
    if (!p?.draft.trim()) return;
    const text = p.draft;
    s.patch(p.id, (p) => ({ ...p, draft: "" }));
    // @ 语法不再作为路由依据：点名由调度从发言内容里识别
    void round(p.id, text, reference, "human");
    setReference("");
  }
  function hovering(id: string | null) {
    clearTimeout(hoverTimer.current);
    if (hover === "dog") {
      // 从桌面模型移向上方摘要时，允许指针短暂穿过画布。
      if (id !== "dog") {
        hoverTimer.current = setTimeout(() => setHover(id), 450);
      }
    } else if (id === "dog") {
      hoverTimer.current = setTimeout(() => setHover("dog"), 250);
    } else setHover(id);
  }
  const previewDome = domePreviewId === p.id;
  const marsDomeBase = previewDome || p.themeChoice === "mars-dome" ||
    p.sceneSpec?.environment.basePreset === "mars-dome";
  return (
    <main className={trial ? "teaching-trial" : undefined}>
      <Room
        theme={previewDome ? presets["mars-dome"] : p.themeConfig || presets.classroom}
        themeChoice={previewDome ? "mars-dome" : p.themeChoice}
        sceneSpec={previewDome ? undefined : p.sceneSpec}
        paused={composing}
        modelUrl={
          DEMO_ONLY || p.themeChoice === "mars-dome" || marsDomeBase
            ? undefined
            : p.coreModelUrl
        }
        slots={p.slots}
        speaker={speaker}
        thinking={thinking}
        onSummary={() => {
          if (trial) { reading.pin("dog"); return; }
          clearTimeout(hoverTimer.current);
          setHover(null);
          pinSummary(value => !value);
        }}
        onHover={trial ? target => {
          reading.hover(target === "dog" ? "dog" : null);
          setHover(target === "dog" ? null : target);
        } : hovering}
        onClick={index => {
          if (trial) reading.close();
          const member = p.slots[index];
          if (trial && member && PERSONAL_IDS.includes(member.id)) {
            setHover(null);
            speech.setPanel(member.id);
          } else if (index >= 0) setManage(index);
          else { pinSummary(false); setLibOpen(false); }
        }}
        onLoad={setLoading}
      />
      {!DEMO_ONLY && !marsDomeBase && (
        <CoreModel
          project={p}
          onReady={(url) => {
            if (p.coreModelUrl !== url)
              s.patch(p.id, (p) => ({ ...p, coreModelUrl: url }));
          }}
        />
      )}
      <header>
        <div className="project-control">
          <button className="purple" onClick={() => setMenu(!menu)}>
            切换项目⌄
          </button>
          <span title={p.name}>{p.name}</span>
        </div>
        <div className="header-right">
          <span className="status-dot" />
          {me ? "参与中" : "旁观中"}
          <span>{p.slots.filter(Boolean).length} / 4</span>
          {trial && <button onClick={() => reading.pin("dog")}>会议摘要</button>}
          <button onClick={() => trial ? reading.pin(libMember) : setLibOpen(!libOpen)}>资料库 ▤</button>
          <button onClick={() => setRecords(!records)}>发言记录 ☰</button>
        </div>
        {import.meta.env.VITE_BRANCH_TAG && (
          <span className="branch-tag" title="当前运行的开发分支">
            {import.meta.env.VITE_BRANCH_TAG} · {mode === "live" ? dialogue : "离线"}
          </span>
        )}
      </header>
      <div className="topic" ref={topicArea}>
        <button
          className="topic-trigger"
          aria-label="切换讨论问题"
          aria-expanded={topicMenu}
          onClick={() => {
            setTopicMenu(!topicMenu);
            setMenu(false);
          }}
        >
          <small>当前讨论问题</small>
          <h1>
            {p.topic} <span>⌄</span>
          </h1>
        </button>
        {topicMenu && (
          <section className="topic-menu" aria-label="讨论问题列表">
            <small>{updating ? "本轮讨论和摘要更新完成后可切换问题" : "项目讨论问题"}</small>
            {projectTopics(p).map((t) => (
              <button
                key={t.id}
                disabled={updating}
                onClick={() => {
                  s.patch(p.id, (p) => selectTopic(p, t.id));
                  setReference("");
                  setHover(null);
                  setTopicMenu(false);
                }}
              >
                {t.id === (p.activeTopicId || "initial") ? "●" : "○"} {t.title}
              </button>
            ))}
            <button
              className="add-topic"
              disabled={updating}
              onClick={() => {
                setTopicTitle("");
                setNewTopic(true);
                setTopicMenu(false);
              }}
            >
              ＋ 新增问题
            </button>
          </section>
        )}
      </div>
      {newTopic && (
        <div className="scrim">
          <form
            className="modal"
            onSubmit={(e) => {
              e.preventDefault();
              if (!topicTitle.trim() || updating) return;
              s.patch(p.id, (p) => appendTopic(p, topicTitle));
              setReference("");
              setHover(null);
              setNewTopic(false);
            }}
          >
            <small>为当前项目开启新的讨论</small>
            <h2>新增问题</h2>
            <label>
              讨论问题
              <textarea
                autoFocus
                aria-label="新的讨论问题"
                value={topicTitle}
                maxLength={300}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="你们希望接着讨论什么？"
              />
            </label>
            <div className="actions">
              <button type="button" onClick={() => setNewTopic(false)}>
                取消
              </button>
              <button
                type="submit"
                className="purple"
                disabled={!topicTitle.trim() || updating}
              >
                新增并切换
              </button>
            </div>
          </form>
        </div>
      )}
      {menu && (
        <section className="project-menu">
          <small>教学讨论 · 我的项目</small>
          <button onClick={switchInterface}>{trial ? "返回原界面" : "试用新版交互"}</button>
          {previewDome && <button onClick={() => { setDomePreviewId(null); setMenu(false); }}>恢复项目原场景</button>}
          <button disabled={recordsBusy} onClick={async () => {
            await pendingSaves();
            location.assign("?screen=public");
          }}>公共屏 · 独立记录和自动开场</button>
          <button
            onClick={() => {
              setSceneDescription(null);
              setThemeChoice("mars-dome");
              setSceneError("");
              setEditingId(null);
              setName("");
              setTopic("");
              setCreate(true);
              setMenu(false);
            }}
          >
            ＋ 新建项目
          </button>
          {s.projects.map((x) => (
            <button
              key={x.id}
              onContextMenu={(e) => {
                e.preventDefault();
                setProjectMenu({
                  id: x.id,
                  x: Math.max(8, Math.min(e.clientX, window.innerWidth - 180)),
                  y: Math.max(8, Math.min(e.clientY, window.innerHeight - 110)),
                });
              }}
              onClick={() => {
                s.switchTo(x.id);
                setMenu(false);
              }}
            >
              {x.id === p.id ? "●" : "○"} {x.name}
            </button>
          ))}
        </section>
      )}
      {projectMenu && (
        <div
          className="project-context"
          role="menu"
          aria-label="项目操作"
          style={{ left: projectMenu.x, top: projectMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            role="menuitem"
            onClick={() => {
              const project = s.projects.find((x) => x.id === projectMenu.id);
              if (!project) return;
              setSceneDescription(project.sceneDescription ?? null);
              setThemeChoice(
                DEMO_ONLY && project.themeChoice === "generated"
                  ? "classroom"
                  : project.themeChoice || "classroom",
              );
              setSceneError("");
              setEditingId(project.id);
              setName(project.name);
              setTopic(projectTopics(project)[0].title);
              setCreate(true);
              setMenu(false);
              setProjectMenu(null);
            }}
          >
            编辑项目
          </button>
          <button
            role="menuitem"
            className="danger"
            onClick={() => {
              setProjectAction({ id: projectMenu.id, kind: "delete" });
              setProjectMenu(null);
            }}
          >
            删除项目
          </button>
        </div>
      )}
      {projectAction && (
        <div
          className="scrim"
          onKeyDown={(e) => {
            if (e.key === "Escape") setProjectAction(null);
          }}
        >
          <form
            className="modal"
            onSubmit={async (e) => {
              e.preventDefault();
              await s.remove(projectAction.id);
              setProjectAction(null);
            }}
          >
            <h2>删除项目</h2>
            <p>
              确定删除「
              {s.projects.find((x) => x.id === projectAction.id)?.name}
              」？该项目的讨论记录将一并删除，此操作无法撤销。
            </p>
            <div className="actions">
              <button
                type="button"
                autoFocus={projectAction.kind === "delete"}
                onClick={() => setProjectAction(null)}
              >
                取消
              </button>
              <button type="submit" className="purple">
                确认删除
              </button>
            </div>
          </form>
        </div>
      )}
      <div className="brand">
        <b>共构</b>
        <span>COCREATE / SPATIAL LAB</span>
      </div>
      <div className="mode">
        <span className="dot" />{" "}
        <select
          aria-label="AI 模式"
          value={mode}
          onChange={(e) => setMode(e.target.value as Mode)}
          disabled={DEMO_ONLY || busy}
        >
          {!DEMO_ONLY && <option value="live">真实 AI</option>}
          <option value="offline">离线演示</option>
        </select>
        <span>跨学科协作空间</span>
      </div>
      {loading && <div className="loading">{loading}</div>}
      {p.slots.map((m, i) => (
        <div key={i} className={"anchor slot-" + i}>
          {!m ? (
            <button className="empty" onClick={() => setManage(i)}>
              ＋ 添加成员
            </button>
          ) : (
            <span className={"name-tag " + (m.id === speaker ? "active" : "")}>
              {m.kind === "ai" ? (
                <button className="profile-link" aria-label={m.name + "资料卡"}
                  onPointerEnter={() => { if (trial) reading.hover(m.id); }}
                  onPointerLeave={() => { if (trial) reading.hover(null); }}
                  onClick={() => {
                  if (trial) { setLibMember(m.id); reading.pin(m.id); return; }
                  setLibMember(m.id);
                  setLibOpen(true);
                  setHover(null);
                }}>{m.name}</button>
              ) : m.name}
              <small
                title={
                  m.kind === "ai"
                    ? ["zhou", "li"].includes(m.id)
                      ? "基于公开学术资料构建的 AI 模拟角色，非院士本人"
                      : "AI 模拟成员"
                    : undefined
                }
              >
                {m.discipline}
                {m.kind === "ai" ? " · AI" : ""}
              </small>
              {trial && PERSONAL_IDS.includes(m.id) &&
                <button className="student-trigger" aria-label={"管理" + m.name} onClick={() => setManage(i)}>⚙</button>}
              {PERSONAL_IDS.includes(m.id) && (
                <button className="student-trigger" aria-label={m.name + "发言"}
                  aria-expanded={speech.panel === m.id}
                  onClick={() => {
                    setHover(null);
                    if (trial) reading.close();
                    speech.setPanel(speech.panel === m.id ? "" : m.id);
                  }}>
                  {speech.states[m.id]?.phase === "draft" ? "查看草稿" : "发言"}
                </button>
              )}
            </span>
          )}
        </div>
      ))}
      {thinking && idx >= 0 && hover !== String(idx) && (
        <div className={"speech speech-" + idx}>
          <small>{current?.name} · 思考中</small>
          <p className="speech-part">正在思考…</p>
        </div>
      )}
      {playback && idx >= 0 && (
        <SpeechBubble
          playback={playback}
          slot={idx}
          title={current?.name + " · " + (playback.explanation ? "AI 辅助解释" : "发言")}
        />
      )}
      {hover && hover !== "dog" && !(trial && p.slots[Number(hover)]?.id === speech.panel) && !(playback && hover === String(idx)) && p.slots[Number(hover)] && (
        <MemberSummaryBubble
          projectId={p.id}
          topicId={p.activeTopicId || "initial"}
          topic={p.topic}
          member={p.slots[Number(hover)]!}
          messages={p.messages}
          slot={hover}
        />
      )}
      {(trial ? card?.id === "dog" : summaryPinned || hover === "dog") && (
        <section
          className="summary"
          data-speaker={!trial && idx >= 0 ? (idx < 2 ? "left" : "right") : undefined}
          onPointerOver={() => clearTimeout(hoverTimer.current)}
          {...(trial ? reading.cardProps : {onPointerLeave: () => hovering(null)})}
        >
          {trial ? <ReadingHeader reading={reading} label={updating ? "会议摘要 · 更新中" : "会议摘要"} /> : <>
          <button style={{float:"right"}} onClick={() => {
            clearTimeout(hoverTimer.current);
            setHover(null);
            pinSummary(!summaryPinned);
          }}>{summaryPinned ? "收起 ×" : "固定摘要"}</button>
          <small>会议摘要 · {updating ? "更新中" : "当前进度"}</small>
          </>}
          <h3>{trial ? p.topic : "从不同专业，看同一个问题"}</h3>
          <div className="summary-content">
            <div className="summary-lines">
              {p.summary.positions.map((x, i) => (
                <p key={i}>{x}</p>
              ))}
            </div>
            <label>共识</label>
            <p>{p.summary.consensus}</p>
            {trial && <><label>分歧</label><p>{p.summary.disagreements?.join("；") || "暂无明确分歧记录"}</p></>}
            <label>下一步</label>
            <p>{p.summary.next}</p>
          </div>
          <button
            className="purple save-library"
            disabled={updating || !p.messages.length || personalIds.length === 0 || librarySaved}
            onClick={async () => {
              if (!personalIds.length) {
                setSaveState("fail");
                return;
              }
              const record: LibraryRecord = {
                id: uid(),
                memberIds: personalIds,
                projectId: p.id,
                projectName: p.name,
                topicId: p.activeTopicId || "initial",
                topic: p.topic,
                savedAt: new Date().toISOString(),
                participants: p.slots
                  .filter((m): m is Member => !!m && m.kind === "ai")
                  .map((m) => m.name),
                memory: buildMemory(p.topic, p.summary, p.messages, personalIds),
                positions: p.summary.positions,
                consensus: p.summary.consensus,
                next: p.summary.next,
              };
              const ok = await s.saveToLibrary(record);
              setSaveState(ok ? "saved" : "dup");
            }}
          >
            {librarySaved
              ? "本场讨论已保存 ✓"
              : saveState === "fail"
                ? "无个人 Agent 在场，无法保存"
                : "保存至资料库"}
          </button>
          {(librarySaved || saveState === "saved") && (
            <small className="save-hint">
              已存入在场个人 Agent 的 L4 协作记忆，刷新后仍可用。
            </small>
          )}
        </section>
      )}
      {(trial ? card && card.id !== "dog" : libOpen) && (
        <LibraryPanel
          reading={trial ? reading : undefined}
          member={trial && card ? card.id : libMember}
          onSelect={id => {setLibMember(id); if (trial) reading.pin(id);}}
          onClose={() => setLibOpen(false)}
          library={s.library}
          activeMemberIds={p.slots
            .filter((m): m is Member => !!m)
            .map((m) => m.id)}
        />
      )}
      {records && (
        <aside className="records">
          <div className="panel-title">
            <h3>发言记录</h3>
            <button onClick={() => setRecords(false)}>收起 ×</button>
          </div>
          <div className="record-actions">
            <span>当前问题 · {p.messages.length} 条</span>
            <button disabled={!p.messages.length} onClick={() => downloadRecords(p)}>导出 TXT</button>
            <button disabled={!p.messages.length || recordsBusy} onClick={() => {
              if (!window.confirm(`清空「${p.topic}」的 ${p.messages.length} 条发言？\n\n本问题的摘要、观点和 Agent 上下文将同步重置，无法撤销。其他问题、未发送的草稿和资料库文件会保留。建议先导出记录。`)) return;
              studentUpdates.current.delete(p.id);
              setSaveState("");
              s.patch(p.id, clearRecords);
            }}>清空记录</button>
          </div>
          {recordsBusy && !!p.messages.length && <p className="muted">发言和摘要更新结束后可清空记录</p>}
          {!p.messages.length && <p>当前问题暂无发言</p>}
          {p.messages.map((m) => (
            <article key={m.id}>
              <small>
                {m.author.name} · {m.author.discipline}
                {m.kind === "explanation" ? " · AI 辅助解释" : ""}
                {/* P8：Agent 代笔的发言要能看出来，不能和本人亲口说的混在一起 */}
                {messageSource(m) === "agent" ? (
                  <em className="agent-tag"> · AI 代笔</em>
                ) : null}
              </small>
              {m.reference && (
                <blockquote>
                  {p.messages.find((x) => x.id === m.reference)?.text}
                </blockquote>
              )}
              <p>{m.text}</p>
              {m.citations?.length ? (
                <div className="speech-citations">
                  {m.citations.slice(0, 2).map((c) =>
                    c.url ? (
                      <a key={c.id} href={c.url} target="_blank" rel="noreferrer">
                        📎 {c.displayTitle}
                      </a>
                    ) : (
                      <span key={c.id}>📎 {c.displayTitle}</span>
                    ),
                  )}
                </div>
              ) : null}
              {me && (
                <button
                  onClick={() => {
                    setReference(m.id);
                    setRecords(false);
                  }}
                >
                  引用 ↗
                </button>
              )}
            </article>
          ))}
        </aside>
      )}
      <footer>
        <div className="hint">◎ 将鼠标停留在桌面模型上，查看讨论进展</div>
        {me || p.slots.every(Boolean) ? (
          <div className="composer">
            {!me && (
              <div className="reference">
                主持人模式 · 四位 Agent 已入座，提问将转达全组
              </div>
            )}
            {reference && (
              <div className="reference">
                引用 ·{" "}
                {p.messages.find((m) => m.id === reference)?.text.slice(0, 35)}
                <button onClick={() => setReference("")}>×</button>
              </div>
            )}
            <div className="input-row">
              <input
                aria-label="发言内容"
                placeholder="发表观点，或直接说「请庄老师讲讲」…"
                value={p.draft}
                onChange={(e) =>
                  s.patch(p.id, (p) => ({ ...p, draft: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) send();
                }}
              />
              <button
                className="purple"
                disabled={!p.draft.trim()}
                onClick={send}
              >
                {p.draft.trim() || !busy ? "发送 ↗" : thinking ? "思考中…" : playback ? "讨论中…" : "选人中…"}
              </button>
            </div>
          </div>
        ) : (
          <button
            className="purple join"
            onClick={() => {
              const free = p.slots.findIndex((m) => !m);
              setManage(free >= 0 ? free : 3);
            }}
          >
            ＋ 加入讨论
          </button>
        )}
      </footer>
      {panelMember && (
        <StudentPanel slot={trial ? p.slots.indexOf(panelMember) : undefined} key={panelMember.id} member={panelMember} speech={speech} />
      )}
      {(error || s.error) && (
        <div className="error" role="alert">
          {error || s.error}
          <button onClick={() => setError("")}>×</button>
          {error && failed.current && (
            <button
              onClick={() => {
                setError("");
                failed.current &&
                  void round(
                    failed.current.id,
                    failed.current.text,
                    failed.current.ref,
                    failed.current.source, failed.current.speakerId, true,
                  );
              }}
              disabled={busy}
            >
              重试
            </button>
          )}
        </div>
      )}
      {create && !composing && (
        <div className="scrim">
          <section className="modal">
            <small>{editingId ? "修改项目信息" : "开启一场新的讨论"}</small>
            <h2>{editingId ? "编辑项目" : "创建项目"}</h2>
            <label>
              项目名称
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：机器人小狗原型"
              />
            </label>
            <label>
              首个讨论问题
              <textarea
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="你们希望一起解决什么问题？"
              />
            </label>
            <div className="theme-field">
              <span>主题场景</span>
              <div
                className="theme-options"
                role="radiogroup"
                aria-label="主题场景"
              >
                {(
                  [
                    ["classroom", "讨论教室", "冷白紫色教室 · 机器人小狗"],
                    ["mars", "火星基地", "火星地表 · 探索机器人"],
                    [
                      "mars-dome",
                      "火星科研穹顶",
                      "火星落日 · 透明玻璃穹顶 · 科研讨论区",
                    ],
                    [
                      "generated",
                      "结合项目内容创建场景",
                      "AI 根据项目名称与问题设计场景",
                    ],
                  ] as const
                )
                  .filter(([value]) => !DEMO_ONLY || value !== "generated")
                  .map(([value, title, description]) => (
                    <div
                      key={value}
                      className={
                        "theme-option-card " +
                        (themeChoice === value ? "selected" : "")
                      }
                    >
                      <button
                        type="button"
                        key={value}
                        role="radio"
                        aria-checked={themeChoice === value}
                        disabled={generating}
                        className={themeChoice === value ? "selected" : ""}
                        onClick={() => {
                          setThemeChoice(value);
                          setSceneError("");
                        }}
                      >
                        <b>{title}</b>
                        <small>{description}</small>
                      </button>
                      {value === "generated" && themeChoice === "generated" && (
                        <label className="scene-description">
                          场景描述
                          <textarea
                            aria-label="场景描述"
                            value={descriptionText}
                            maxLength={600}
                            disabled={generating}
                            onChange={(e) =>
                              setSceneDescription(e.target.value)
                            }
                            placeholder="描述你希望呈现的场景、核心物体、风格与配色"
                          />
                          <small>已根据项目内容预填，可自由修改。</small>
                          {p.coreModelUrl && editingId === p.id && (
                            <small>
                              已有核心模型将继续复用，修改描述不会重新生成模型。
                            </small>
                          )}
                        </label>
                      )}
                    </div>
                  ))}
              </div>
              {sceneError && (
                <p className="scene-error" role="alert">
                  {sceneError}
                </p>
              )}
            </div>
            <div className="actions">
              <button disabled={generating} onClick={() => setCreate(false)}>
                取消
              </button>
              <button
                className="purple"
                disabled={
                  generating ||
                  !name.trim() ||
                  !topic.trim() ||
                  (themeChoice === "generated" && !descriptionText.trim())
                }
                onClick={async () => {
                  setSceneError("");
                  setGenerating(true);
                  try {
                    const existing = s.projects.find((x) => x.id === editingId);
                    if (themeChoice === "generated") {
                      setComposing(true);
                      return;
                    }
                    const themeConfig = presets[themeChoice];
                    if (editingId) {
                      if (editingId === domePreviewId) setDomePreviewId(null);
                      s.patch(editingId, (p) => {
                        const topics = projectTopics(p);
                        const first = topics[0];
                        const updated = topics.map((t) =>
                          t.id === first.id ? { ...t, title: topic.trim() } : t,
                        );
                        return {
                          ...p,
                          name: name.trim(),
                          themeChoice,
                          sceneSpec: undefined,
                          sceneDescription: undefined,
                          themeConfig,
                          topics: updated,
                          topic:
                            (p.activeTopicId || "initial") === first.id
                              ? topic.trim()
                              : p.topic,
                        };
                      });
                    } else
                      s.add({
                        ...createProject(name.trim(), topic.trim()),
                        themeChoice,
                        sceneDescription: undefined,
                        themeConfig,
                      });
                    setEditingId(null);
                    setCreate(false);
                    setName("");
                    setTopic("");
                  } catch (e) {
                    setSceneError("场景创建失败，请重试或选择预制场景。");
                  } finally {
                    setGenerating(false);
                  }
                }}
              >
                {generating
                  ? "正在创建场景…"
                  : themeChoice === "generated"
                    ? "生成并预览"
                    : editingId
                      ? "保存修改"
                      : "创建并进入 ↗"}
              </button>
            </div>
          </section>
        </div>
      )}
      {create && composing && (
        <Composer
          offline={mode === "offline"}
          name={name.trim()}
          topic={topic.trim()}
          description={descriptionText.trim()}
          projectId={editingId || undefined}
          initial={s.projects.find((x) => x.id === editingId)?.sceneSpec}
          modelUrl={
            DEMO_ONLY
              ? undefined
              : s.projects.find((x) => x.id === editingId)?.coreModelUrl
          }
          onBack={() => setComposing(false)}
          onApply={(sceneSpec: SceneSpec) => {
            if (editingId)
              s.patch(editingId, (project) => {
                const topics = projectTopics(project);
                const first = topics[0];
                return {
                  ...project,
                  name: name.trim(),
                  sceneDescription: descriptionText.trim(),
                  themeChoice: "generated",
                  themeConfig: presets.classroom,
                  sceneSpec,
                  topics: topics.map((t) =>
                    t.id === first.id ? { ...t, title: topic.trim() } : t,
                  ),
                  topic:
                    (project.activeTopicId || "initial") === first.id
                      ? topic.trim()
                      : project.topic,
                };
              });
            else
              s.add({
                ...createProject(name.trim(), topic.trim()),
                sceneDescription: descriptionText.trim(),
                themeChoice: "generated",
                sceneSpec,
                themeConfig: presets.classroom,
              });
            setComposing(false);
            if (editingId === domePreviewId) setDomePreviewId(null);
            setCreate(false);
            setEditingId(null);
            setName("");
            setTopic("");
          }}
        />
      )}
      {manage !== null && (
        <div className="scrim">
          <section className="modal">
            <small>槽位 {manage + 1} / 4</small>
            <h2>{p.slots[manage] ? "管理成员" : "添加成员"}</h2>
            <div className="roster">
              {roster.map((m) => (
                <button
                  key={m.id}
                  disabled={p.slots.some(
                    (x, i) => i !== manage && x?.id === m.id,
                  )}
                  onClick={() =>
                    updateMember({
                      ...m,
                      discipline: m.kind === "user" ? discipline : m.discipline,
                    })
                  }
                >
                  <span className="avatar-letter">{m.name[0]}</span>
                  <span>
                    <b>{m.name}</b>
                    <small>
                      {m.kind === "user" ? "个人分身" : m.discipline + " · AI"}
                    </small>
                  </span>
                  <span>＋</span>
                </button>
              ))}
            </div>
            <label>
              我的专业
              <input
                value={discipline}
                onChange={(e) => setDiscipline(e.target.value)}
                placeholder="未填写时使用通俗解释"
              />
            </label>
            <div className="actions">
              {p.slots[manage] && (
                <button onClick={() => updateMember(null)}>移除成员</button>
              )}
              <button onClick={() => setManage(null)}>取消</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
