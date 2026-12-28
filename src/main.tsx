import {OpenSource,SourceLinks,SourcePanel} from "./show/SourceLinks";
import type {Inspiration} from "./brainstorm/content";
import {teacherLabel} from "./teacherLabel";
import {materials,frames} from "./show/ideas";
import { Composer } from "./scene/Composer";
import type { SceneSpec } from "./scene/spec";
import { clearDiscussion } from "./teaching/mars";
import { DEMO_ONLY, LIVE } from "./config";
import { CoreModel } from "./CoreModel";
import { presets, type ThemeChoice } from "./themes";
import { buildMemory } from "./memory";
import { isStudent } from "./memberLibrary";
import {
  projectTopics,
  selectTopic,
  appendTopic,
  libraryKey,
} from "./contracts";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Room } from "./Room";
import { IdeaPanel } from "./brainstorm/IdeaPanel";
import { useBrainstorm } from "./brainstorm/useBrainstorm";
import { useStore } from "./store";
import {
  createProject,
  replaceMember,
  roster,
  uid,
  type LibraryRecord,
  type Member,
} from "./contracts";
import type { Mode } from "./ai";
import { useDiscussion } from "./useDiscussion";
import { ReadingHeader, readingTimes } from "./useReading";
import { Roles, useStageUI } from "./Roles";
import { useMeeting } from "./useMeeting";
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
    [saveState, setSaveState] = useState<"" | "saved" | "dup" | "fail">(""),
    [mode] = useState<Mode>(LIVE?"live":"offline"),
    [error, setError] = useState(""),
    [loading, setLoading] = useState("正在布置讨论空间…"),
    [retryModels, setRetryModels] = useState(0);
  const suggestedDescription = (
    "为“" +
    (name.trim() || "当前项目") +
    "”设计一个主题场景，围绕“" +
    (topic.trim() || "项目的核心讨论问题") +
    "”，突出相关的核心展示物、环境氛围与配色。"
  ).slice(0, 600);
  const descriptionText = sceneDescription ?? suggestedDescription;
  const [source,setSource]=useState<Inspiration|null>(null);
  const d = useDiscussion(p, mode, loading.startsWith("正在") || !!source,!!source);
  const hiddenSeats=p?.slots.map(m=>!!m && !d.present(m.id))??[];
  const activeId = d.playing?.author.id ?? d.turn?.memberId;
  const ui = useStageUI(p, p?.slots.findIndex((m) => m?.id === activeId) ?? -1,
    !!(create || composing || newTopic || projectAction || manage !== null || menu || topicMenu || projectMenu));
  useEffect(()=>{
    if(!d.notice)return;
    if(d.notice.includes("未轮到")||d.notice.includes("已结束")){
      ui.setOpened("");ui.setEditing("");
    }
    const timer=setTimeout(d.clearNotice,2800);
    return ()=>clearTimeout(timer);
  },[d.notice]);
  const records = ui.reading.drawer === "records";
  const step=p?.showStep;
  const [showIdeas,setShowIdeas]=useState(true);
  const ideas=React.useMemo(()=>p && step!==undefined?materials(p,step):[],[p?.messages,step,p?.slots]);
  const brainstorm = useBrainstorm(p, s.library, ui.reading, d.paused,step===undefined?undefined:{
    enabled:showIdeas,ideas,toggle:()=>setShowIdeas(v=>!v)
  });
  // 发言是自动卡片唯一的时钟。暂停时保留，手动关闭只对本条消息生效。
  const [dismissedMessage,setDismissedMessage]=useState<string>();
  const playing=d.playing;
  const frame=playing?.scriptCue && playing.id!==dismissedMessage && showIdeas
    ? frames.find(f=>f.feature && f.at===playing.scriptCue) : undefined;
  const feature=frame && !ui.reading.card && !records && !source
    ? ideas.find(i=>i.id===frame.id) : undefined;
  const dismissFeature=()=>setDismissedMessage(playing?.id);
  // 自动展开舷窗时复用手动详情的投影定位，不固定阅读状态。
  const windowPreview=feature?.id==="card/window" ? feature : undefined;
  const panelIdea=ui.reading.card?.idea ?? windowPreview;
  const lastCue=useRef<number|undefined>(undefined);
  useEffect(()=>{
    if(!d.playing && lastCue.current===14 && step===14)ui.reading.pin("dog");
    lastCue.current=d.playing?.scriptCue;
  },[d.playing?.id,step]);
  const meeting = useMeeting(p, mode);
  useEffect(() => {
    void s.init();
  }, []);
  useEffect(() => {
    setShowIdeas(true);
    setTopicMenu(false);
    setNewTopic(false);
    setManage(null);
    setError("");
    setSaveState("");
  }, [s.active, p?.activeTopicId]);
  if (!p) return <div className="boot">共构 · 正在打开空间</div>;
  const { updating } = meeting;
  const currentJob = d.turn && d.jobs.get(d.turn.memberId);
  const thinking =
    !!currentJob &&
    ["countdown", "thinking", "generating", "waiting"].includes(
      currentJob.phase,
    );
  const speaker = activeId && d.present(activeId) && (d.playing || thinking) ? activeId : "";
  function assign(member: Member, reference?: string) {
    if (!p || !isStudent(member.id)) return;
    const job = d.jobs.get(member.id);
    if (
      job &&
      [
        "recording",
        "transcribing",
        "draft",
        "waiting",
        "generating",
      ].includes(job.phase)
    ) {
      setError("请先完成或取消该成员的录音或起草。");
      return;
    }
    if (reference) d.edit(member, { reference });
    else {
      d.edit(member, {
        text: [p.drafts?.[member.id]?.text, p.draft].filter(Boolean).join("\n"),
      });
      s.patch(p.id, (now) => ({ ...now, draft: "" }));
    }
    ui.reading.close();
    ui.setQuote("");
    ui.setOpened(member.id);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLInputElement>(
          ".speech-" + p.slots.indexOf(member) + " input",
        )
        ?.focus(),
    );
  }
  // P6：在场个人 Agent 与当前讨论的协作记忆保存状态（实时，随话题切换自动复位）
  const students = p.slots.filter((m): m is Member => !!m && isStudent(m.id) && d.present(m.id));
  const personalIds = p.slots.flatMap(m=>m && isStudent(m.id)?[m.id]:[]);
  const librarySaved = s.library.some(
    (x) =>
      libraryKey(x.projectId, x.topicId, x.memberIds) ===
      libraryKey(p.id, p.activeTopicId || "initial", personalIds),
  );
  function updateMember(m: Member | null) {
    try {
      s.patch(p!.id, (p) => replaceMember(p, manage!, m));
      setManage(null);
      ui.clear();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const marsDomeBase = p.sceneSpec?.environment.basePreset === "mars-dome";
  return (
    <OpenSource.Provider value={setSource}>
    <main style={{
      "--reading-in": readingTimes.fadeIn + "ms",
      "--reading-out": readingTimes.fadeOut + "ms",
    } as React.CSSProperties}
      onClickCapture={(e) => {
        const target = e.target as Element;
        if (target.closest(".source-tags")) return;
        if (brainstorm.selected) {
          // 场景点击交给 Room 拾取，拖动相机时保留详情。
          if (!target.closest(".idea-panel,.room canvas")) ui.reading.close();
        } else if ((records || ui.card) && !target.closest(".records,.role-profile,.name-tag,[data-drawer],canvas"))
          ui.reading.close();
      }}>
      <Room
        key={marsDomeBase || p.themeChoice === "mars-dome" ? p.id+":"+(p.activeTopicId||"initial") : undefined}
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
        hiddenSeats={hiddenSeats}
        brainstorm={windowPreview ? {...brainstorm,selected:windowPreview} : brainstorm}
        speaker={speaker}
        messageId={d.playing?.id}
        readingPaused={d.paused}
        showScene={step===undefined?undefined:step>=12?2:step>=8?1:0}
        thinking={thinking}
        onHover={ui.hovering}
        onSummary={() => ui.reading.pin("dog")}
        retryModels={retryModels}
        onClick={(i) => {
          if (i < 0) ui.clear();
          else if (!p.slots[i]) setManage(i);
          else { ui.reading.close(); ui.setOpened(p.slots[i]!.id); }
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
          <span>{p.name}</span>
        </div>
        <div className="header-right">
          <span className="status-dot" />
          公共屏
          <span>{p.slots.filter(m=>m && d.present(m.id)).length} / 4</span>
          <button data-drawer onClick={()=>ui.reading.pin("dog")}>会议纪要</button>
          <button data-drawer aria-expanded={!!ui.card} onClick={() => {
            setMenu(false);
            if (ui.card && ui.reading.card?.pinned) ui.closeCard();
            else ui.showCard(ui.card || students[0]?.id || p.slots.find(m=>m && d.present(m.id))?.id || "zhou");
          }}>资料库 ▤</button>
          <button data-drawer aria-expanded={records} onClick={() => {
            setMenu(false);
            ui.reading.toggleDrawer("records");
          }}>发言记录 ☰</button>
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
            if(p.showStep!==undefined)return setError("预设对话使用固定议题，请切换项目开展其他讨论。");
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
            <small>项目讨论问题</small>
            {projectTopics(p).map((t) => (
              <button
                key={t.id}

                onClick={() => {
                  s.patch(p.id, (p) => selectTopic(p, t.id));

                  ui.clear();
                  setTopicMenu(false);
                }}
              >
                {t.id === (p.activeTopicId || "initial") ? "●" : "○"} {t.title}
              </button>
            ))}
            <button
              className="add-topic"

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
              if (!topicTitle.trim()) return;
              s.patch(p.id, (p) => appendTopic(p, topicTitle));

              ui.clear();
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
                disabled={!topicTitle.trim()}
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
                if(x.showStep!==undefined)return;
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
              {x.id === p.id ? "✓" : "○"} {x.name}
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
          onChange={(e) => {
            const url=new URL(location.href);
            if(e.target.value==="live")url.searchParams.set("mode","live");
            else url.searchParams.delete("mode");
            location.assign(url.href);
          }}
          disabled={DEMO_ONLY || [...d.jobs.values()].some(j=>["recording","transcribing"].includes(j.phase))}
        >
          {!DEMO_ONLY && <option value="live">真实 AI</option>}
          <option value="offline">离线演示</option>
        </select>
        <span>{p.showStep!==undefined?(d.draftHint||"火星预设对话"):"跨学科协作空间"}</span>
      </div>
      {loading && (
        <div className="loading">
          {loading}
          {loading.includes("人物") && (
            <button onClick={() => setRetryModels((v) => v + 1)}>重试</button>
          )}
        </div>
      )}
      <Roles p={p} d={d} ui={ui} manage={p.showStep===undefined?setManage:()=>setError("预设对话使用固定成员。")} />
      {feature && !windowPreview && (
        <div className="source-dialog show-feature" data-left={p.slots.findIndex(m=>m?.id===feature.memberId)>=2}>
          <IdeaPanel key={feature.id} panelRef={null} idea={feature} onClose={dismissFeature} />
        </div>
      )}
      {panelIdea && (
        <IdeaPanel key={panelIdea.id} panelRef={brainstorm.panelRef} idea={panelIdea}
          onClose={windowPreview ? dismissFeature : ui.reading.close} />
      )}
      {ui.hover === "dog" && (
        <section
          className="summary"
          {...ui.reading.cardProps}
          aria-label="会议摘要"
        >
          <ReadingHeader reading={ui.reading} label={"会议摘要 · " + (updating ? "更新中" : "当前进度")} />
          <h3>{p.topic}</h3>
          <small>
            {p.slots.flatMap((m) => (m ? [m.name] : [])).join(" · ")}　已发言{" "}
            {p.messages.length} 次
          </small>
          {meeting.error && (
            <div>
              {meeting.error}
              <button onClick={meeting.retry}>重试</button>
            </div>
          )}
          <div className="summary-content">
            <div className="summary-lines">
              {p.summary.positions.map((x, i) => (
                <p key={i}>{x}</p>
              ))}
            </div>
            <label>共识</label>
            <p>{p.summary.consensus}</p>
            <label>分歧</label>
            <p>{p.summary.disagreements?.join("；") || "暂无明确分歧记录"}</p>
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
                memory: buildMemory(
                  p.topic,
                  p.summary,
                  p.messages,
                  personalIds,
                ),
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
      {records && (
        <aside className="records">
          <div className="panel-title">
            <h3>发言记录</h3>
            <button disabled={!p.messages.length} onClick={()=>{
              const lines=p.messages.map(m=>m.author.name+(m.scriptCue&&m.source==="agent"?"（预设）":"")+"　"+m.text);
              const url=URL.createObjectURL(new Blob(["\uFEFF",p.name,"\n",...lines.map(line=>"\n"+line)],{type:"text/plain;charset=utf-8"}));
              const a=document.createElement("a");
              a.href=url;a.download=p.name+"-发言记录.txt";a.click();
              setTimeout(()=>URL.revokeObjectURL(url),1000);
            }}>导出</button>
            <button onClick={()=>{
              if(confirm("清空当前议题的发言记录和讨论上下文，并重置场景？")){
                s.patch(p.id,clearDiscussion);
                ui.reading.close();
              }
            }}>清空</button>
            <button onClick={ui.reading.close}>收起 ×</button>
          </div>
          <p className="muted">保留每位参与者的原话</p>
          {!p.messages.length && <p>讨论即将开始</p>}
          {p.messages.map((m) => (
            <article key={m.id}>
              <small>
                {teacherLabel(m.author.name)} · {m.author.discipline}·{" "}
                {m.source
                  ? {
                      manual: "手动输入",
                      agent: m.scriptCue?"预设发言":"Agent 生成",
                      voice: "语音输入",
                    }[m.source]
                  : "历史记录"}
                {m.channel === "device"
                  ? " · 机器人"
                  : m.channel === "web"
                    ? " · 网页"
                    : ""}
                {m.kind === "explanation" ? " · AI 辅助解释" : ""}
                {m.targetId &&
                  " · @" +
                    (roster.find((x) => x.id === m.targetId)?.name ||
                      m.targetId)}
              </small>
              {m.replyTo && m.replyTo !== m.reference && (
                <blockquote>
                  回应 · {p.messages.find((x) => x.id === m.replyTo)?.text}
                </blockquote>
              )}
              {m.reference && (
                <blockquote>
                  {p.messages.find((x) => x.id === m.reference)?.text}
                </blockquote>
              )}
              <p>{m.text}</p>
              <SourceLinks message={m}/>
              {m.rawTranscript && <details><summary>识别原文</summary>{m.rawTranscript}</details>}
              {m.citations?.length ? (
                <div className="speech-citations">
                  {m.citations.slice(0, 2).map((c) =>
                    c.url ? (
                      <a
                        key={c.id}
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        📎 {teacherLabel(c.displayTitle)}
                      </a>
                    ) : (
                      <span key={c.id}>📎 {teacherLabel(c.displayTitle)}</span>
                    ),
                  )}
                </div>
              ) : null}
              {students.length > 0 && (
                <button onClick={() => ui.setQuote(ui.quote === m.id ? "" : m.id)}>
                  引用 ↗
                </button>
              )}
              {ui.quote === m.id && students.length > 0 && (
                <div className="choose-role">
                  由哪位学生追问？
                  {students.map((x) => (
                    <button key={x.id} onClick={() => assign(x, m.id)}>
                      {x.name}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </aside>
      )}
      {p.draft && (
        <aside className="old-draft">
          <strong>上次未发送的草稿</strong>
          <p>{p.draft}</p>
          {students.length ? "选择学生继续编辑" : "请先添加一位学生继续编辑"}
          {students.map((x) => (
            <button key={x.id} onClick={() => assign(x)}>
              {x.name}
            </button>
          ))}
        </aside>
      )}
      {(error || s.error || d.notice) && (
        <div className="error" role="alert">
          {error || s.error || d.notice}
          <button onClick={() => {setError("");d.clearNotice();}}>×</button>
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
                    })
                  }
                >
                  <span className="avatar-letter">{m.name[0]}</span>
                  <span>
                    <b>{m.name}</b>
                    <small>{m.discipline} · {isStudent(m.id) ? "学生 · 真人或 AI" : "专家 · 仅 AI"}</small>
                  </span>
                  <span>＋</span>
                </button>
              ))}
            </div>
            {p.slots.filter(Boolean).length === 2 && p.slots[manage] && (
              <small>至少保留两人，请直接选择替代成员。</small>
            )}
            <div className="actions">
              {p.slots[manage] && p.slots.filter(Boolean).length > 2 && (
                <button onClick={() => updateMember(null)}>移除成员</button>
              )}
              <button onClick={() => setManage(null)}>取消</button>
            </div>
          </section>
        </div>
      )}
    </main>
    {source && <SourcePanel item={source} close={()=>setSource(null)}/>}
    </OpenSource.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
