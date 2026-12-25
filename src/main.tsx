import { allowAutoMention, filterAutoMention } from "./autoMention";
import { Composer } from "./scene/Composer";
import type { SceneSpec } from "./scene/spec";
import { DEMO_ONLY } from "./config";
import { memberMemory, useStudentSpeech } from "./devices/useStudentSpeech";
import { StudentPanel } from "./StudentPanel";
import { CoreModel } from "./CoreModel";
import { presets, type ThemeChoice } from "./themes";
import { MemberSummaryBubble } from "./MemberSummaryBubble";
import { LibraryPanel } from "./LibraryPanel";
import { buildMemory } from "./memory";
import { PERSONAL_IDS } from "./memberLibrary";
import { SpeechBubble, type Playback } from "./SpeechBubble";
import { projectTopics, selectTopic, appendTopic, libraryKey } from "./contracts";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Room } from "./Room";
import { useStore } from "./store";
import {
  createProject,
  replaceMember,
  responders,
  roster,
  uid,
  type Citation,
  type LibraryRecord,
  type Member,
  type Message,
} from "./contracts";
import { reply, localSummary, requestAI, type Mode } from "./ai";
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
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>("classroom");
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
  const s = useStore();
  const p = s.projects.find((p) => p.id === s.active);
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
    [target, setTarget] = useState(""),
    [reference, setReference] = useState(""),
    [mode, setMode] = useState<Mode>(DEMO_ONLY ? "offline" : "live"),
    [busy, setBusy] = useState(false),
    [speaker, setSpeaker] = useState(""),
    [thinking, setThinking] = useState(false),
    [studentQueue, setStudentQueue] = useState<Message[]>([]),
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
    to?: string;
    ref?: string;
  } | null>(null);
  const running = useRef(new Set<string>());
  const active = useRef(s.active);
  active.current = s.active;
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(() => {
    void s.init();
  }, []);
  useEffect(() => {
    setTopicMenu(false);
    setNewTopic(false);
    setHover(null);
    setSpeaker("");
    setPlayback(null);
    setStudentQueue([]);
    setThinking(false);
    setTarget("");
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
  const speech = useStudentSpeech(p, mode, (message) => {
    setStudentQueue((queue) => [...queue, message]);
    const id = active.current;
    // 若正在自动讨论，轮次结束后统一整理，避免每条发言重复请求。
    if (!running.current.has(id)) void summarizeStudent(id);
    else studentUpdates.current.add(id);
  });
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

  // 学生发言立即入库，等当前轮次和气泡播放结束后再按顺序展示。
  useEffect(() => {
    const next = studentQueue[0];
    if (busy || playback) return;
    if (!next) {
      setSpeaker("");
      return;
    }
    setStudentQueue((queue) => queue.slice(1));
    if (!p?.messages.includes(next) || !p.slots.some((m) => m?.id === next.author.id)) return;
    setSpeaker(next.author.id);
    function finish() {
      setPlayback((current) => current?.finish === finish ? null : current);
    }
    setPlayback({
      text: next.text,
      citations: [],
      finish,
    });
  }, [busy, playback, studentQueue, p?.messages, p?.slots]);

  function snapshot(id: string) {
    return useStore.getState().projects.find((p) => p.id === id)!;
  }
  async function show(
    id: string,
    m: Member,
    text: string,
    kind: Message["kind"],
    ref?: string,
    autoMention?: boolean,
    citations?: Citation[],
  ) {
    const current = snapshot(id);
    if (!current?.slots.some((x) => x === m)) return;
    const message: Message = {
      id: uid(),
      author: { ...m },
      text,
      kind,
      reference: ref,
      ...(autoMention ? { autoMention: true } : {}),
      ...(citations?.length ? { citations } : {}),
    };
    s.patch(id, (p) => ({ ...p, messages: [...p.messages, message] }));
    if (active.current === id) {
      setSpeaker(m.id);
      setThinking(false);
      await new Promise<void>((finish) => {
        setPlayback({ text, explanation: kind === "explanation", citations: citations ?? [], finish });
      });
      if (active.current === id && snapshot(id)?.activeTopicId === current.activeTopicId) {
        setSpeaker("");
        setPlayback(null);
      }
    }
  }
  async function round(
    id: string,
    text: string,
    to?: string,
    ref?: string,
    opening = false,
  ) {
    if (running.current.has(id)) return;
    if (active.current === id) setPlayback(null);
    running.current.add(id);
    if (active.current === id) setBusy(true);
    const original = snapshot(id);
    const me = original.slots.find((m) => m?.kind === "user");
    const members = opening
      ? original.slots
          .filter((m): m is Member => !!m && m.kind === "ai")
          .slice(0, 2)
      : responders(original, to);
    try {
      if (me && !opening) await show(id, me, text, "statement", ref);
      for (const member of members) {
        if (snapshot(id).activeTopicId !== original.activeTopicId) return;
        if (!snapshot(id).slots.includes(member)) continue;
        if (active.current === id) {
          setSpeaker(member.id);
          setThinking(true);
        }
        const explain = member.kind === "user";
        const history = snapshot(id).messages;
        const { text: rawOutput, citations } = await reply(mode, {
          member,
          topic: original.topic,
          text,
          messages: history,
          explain,
          discipline: me?.discipline || "通识",
          library: memberMemory(mode, member.id),
        });
        if (snapshot(id).activeTopicId !== original.activeTopicId) return;
        const allowed = !!me && snapshot(id).slots.includes(me) &&
          allowAutoMention(snapshot(id).messages, opening);
        const output = explain ? rawOutput : filterAutoMention(rawOutput, allowed);
        const automatic = !explain && allowed && output.includes("@我");
        await show(
          id,
          member,
          output,
          explain ? "explanation" : "statement",
          ref,
          automatic,
          citations,
        );
        if (
          automatic &&
          snapshot(id).activeTopicId === original.activeTopicId &&
          me &&
          snapshot(id).slots.includes(me)
        ) {
          const { text: explanation } = await reply(mode, {
            member: me,
            topic: original.topic,
            text: output,
            messages: snapshot(id).messages,
            explain: true,
            discipline: me.discipline,
          });
          if (snapshot(id).activeTopicId !== original.activeTopicId) return;
          await show(id, me, explanation, "explanation");
        }
      }
      await summarize(id);
    } catch (e) {
      failed.current = { id, text, to, ref };
      if (active.current === id)
        setError((e as Error).message + "。可重试，或切换离线演示。");
    } finally {
      running.current.delete(id);
      if (studentUpdates.current.has(id)) void summarizeStudent(id);
      if (active.current === id) {
        setBusy(false);
        setSpeaker("");
        setPlayback(null);
        setThinking(false);
      }
    }
  }
  useEffect(() => {
    if (p && !p.opened) {
      const id = p.id;
      s.patch(id, (p) => ({ ...p, opened: true }));
      void round(
        id,
        "请就当前议题提出一个初步方案",
        undefined,
        undefined,
        true,
      );
    }
  }, [p?.id, s.ready]);
  if (!p) return <div className="boot">共构 · 正在打开空间</div>;
  const panelMember = p.slots.find((m) => m?.id === speech.panel);
  const updating = busy || summarizing.has(p.id);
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
    if (!p?.draft.trim() || busy) return;
    if (target && !p.slots.some((m) => m?.id === target)) {
      setError("成员已离场，请重新选择");
      return;
    }
    const text = p.draft;
    // @成员名 路由：文本中 @ 了谁，就由谁回答（优先于下拉选择）
    const mentioned = p.slots.find(
      (m): m is Member => !!m && m.kind === "ai" && text.includes("@" + m.name),
    );
    s.patch(p.id, (p) => ({ ...p, draft: "" }));
    void round(p.id, text, mentioned ? mentioned.id : target, reference);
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
  const marsDomeBase = p.sceneSpec?.environment.basePreset === "mars-dome";
  return (
    <main>
      <Room
        theme={p.themeConfig || presets.classroom}
        themeChoice={p.themeChoice}
        sceneSpec={p.sceneSpec}
        paused={composing}
        modelUrl={
          DEMO_ONLY || p.themeChoice === "mars-dome" || marsDomeBase
            ? undefined
            : p.coreModelUrl
        }
        slots={p.slots}
        speaker={speaker}
        thinking={thinking}
        onHover={hovering}
        onClick={setManage}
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
          <span>{p.name}</span>
        </div>
        <div className="header-right">
          <span className="status-dot" />
          {me ? "参与中" : "旁观中"}
          <span>{p.slots.filter(Boolean).length} / 4</span>
          <button onClick={() => setLibOpen(!libOpen)}>资料库 ▤</button>
          <button onClick={() => setRecords(!records)}>发言记录 ☰</button>
        </div>
        {import.meta.env.VITE_BRANCH_TAG && (
          <span className="branch-tag" title="当前运行的开发分支">
            {import.meta.env.VITE_BRANCH_TAG}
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
                  setTarget("");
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
              setTarget("");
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
          <small>我的项目</small>
          <button
            onClick={() => {
              setSceneDescription(null);
              setThemeChoice("classroom");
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
              {m.name}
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
              {PERSONAL_IDS.includes(m.id) && (
                <button className="student-trigger" aria-label={m.name + "发言"}
                  aria-expanded={speech.panel === m.id}
                  onClick={() => {
                    setHover(null);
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
          hidden={hover === String(idx)}
          title={current?.name + " · " + (playback.explanation ? "AI 辅助解释" : "发言")}
        />
      )}
      {hover && hover !== "dog" && p.slots[Number(hover)] && (
        <MemberSummaryBubble
          projectId={p.id}
          topicId={p.activeTopicId || "initial"}
          topic={p.topic}
          member={p.slots[Number(hover)]!}
          messages={p.messages}
          slot={hover}
        />
      )}
      {hover === "dog" && (
        <section
          className="summary"
          data-speaker={idx >= 0 ? (idx < 2 ? "left" : "right") : undefined}
          onPointerOver={() => clearTimeout(hoverTimer.current)}
          onPointerLeave={() => hovering(null)}
        >
          <small>会议摘要 · {updating ? "更新中" : "当前进度"}</small>
          <h3>从不同专业，看同一个问题</h3>
          <div className="summary-content">
            <div className="summary-lines">
              {p.summary.positions.map((x, i) => (
                <p key={i}>{x}</p>
              ))}
            </div>
            <label>共识</label>
            <p>{p.summary.consensus}</p>
            <label>下一步</label>
            <p>{p.summary.next}</p>
          </div>
          <button
            className="purple save-library"
            disabled={updating || personalIds.length === 0 || librarySaved}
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
      {libOpen && (
        <LibraryPanel
          member={libMember}
          onSelect={setLibMember}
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
          <p className="muted">保留每位参与者的原话</p>
          {!p.messages.length && <p>讨论即将开始</p>}
          {p.messages.map((m) => (
            <article key={m.id}>
              <small>
                {m.author.name} · {m.author.discipline}
                {m.kind === "explanation" ? " · AI 辅助解释" : ""}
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
              <select
                aria-label="指定成员"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="">@ 全组</option>
                {p.slots.filter(Boolean).map((m) => (
                  <option key={m!.id} value={m!.id}>
                    @{m!.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="发言内容"
                placeholder="发表观点，或向成员提问…"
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
                disabled={busy || !p.draft.trim()}
                onClick={send}
              >
                {busy ? "讨论中…" : "发送 ↗"}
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
        <StudentPanel key={panelMember.id} member={panelMember} speech={speech} />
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
                    failed.current.to,
                    failed.current.ref,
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
