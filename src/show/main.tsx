import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Room } from "../Room";
import { useStore } from "../store";
import { buildMemory } from "../memory";
import { isStudent } from "../memberLibrary";
import {
  libraryKey,
  roster,
  uid,
  type Project,
  type LibraryRecord,
  type Member,
} from "../contracts";
import { newShow, minutes, cues } from "../showData";
import { Controls } from "../teaching/show";
import { IdeaPanel } from "../brainstorm/IdeaPanel";
import { ReadingHeader, readingTimes } from "../useReading";
import { useMeeting } from "../useMeeting";
import { Roles } from "./Roles";
import { usePlayback } from "./usePlayback";
import "../style.css";
import "./show.css";

function exitShow() {
  const url = new URL(location.href);
  url.searchParams.set("screen", "public");
  url.searchParams.delete("choose");
  location.assign(url);
}

function App() {
  const s = useStore();
  const p = s.projects.find((x) => x.id === s.active);
  const [choose, setChoose] = useState(() =>
    new URLSearchParams(location.search).has("choose"),
  );
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.delete("choose");
    history.replaceState(null, "", url);
    void s.init();
  }, []);
  if (!p) return <div className="boot">共构 · 正在打开火星科研基地</div>;
  if (choose && (p.showStep || p.messages.length || p.turns?.length)) {
    return (
      <main className="show-resume">
        <div className="scrim">
          <section
            className="modal"
            role="dialog"
            aria-labelledby="resume-title"
          >
            <small>火星科研基地 · 脚本演示</small>
            <h2 id="resume-title">继续上次的演示？</h2>
            <p>
              已完成 {p.showStep ?? 0} / {cues.length}{" "}
              句。开始新一轮会清空本轮发言和纪要，原项目不受影响。
            </p>
            <div className="actions">
              <button onClick={exitShow}>返回项目</button>
              <button
                onClick={() => {
                  s.patch(p.id, () => ({
                    ...newShow(),
                    id: p.id,
                    activeTopicId: uid(),
                  }));
                  setChoose(false);
                }}
              >
                开始新一轮
              </button>
              <button className="purple" onClick={() => setChoose(false)}>
                继续演示
              </button>
            </div>
          </section>
        </div>
      </main>
    );
  }
  return <Show p={p} />;
}

function Show({ p }: { p: Project }) {
  const s = useStore();
  const [saveState, setSaveState] = useState<"" | "saved" | "dup" | "fail">("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState("正在布置讨论空间…");
  const [retryModels, setRetryModels] = useState(0);
  const {
    d,
    ui,
    clean,
    setClean,
    manual,
    setManual,
    brainstorm,
    closeDetail,
    scene,
    setSceneReady,
  } = usePlayback(p, loading.startsWith("正在"));
  const records = ui.reading.drawer === "records";
  const meeting = useMeeting(p, "offline", minutes);
  useEffect(() => {
    setError("");
    setSaveState("");
  }, [p.activeTopicId]);
  const { updating } = meeting;
  const speaker = d.playing?.author.id ?? "";
  function assign(member: Member, reference: string) {
    if (!p || !isStudent(member.id)) return;
    const job = d.jobs.get(member.id);
    if (
      job &&
      job.phase !== "manual" && job.phase !== "error"
    ) {
      setError("请先完成或取消该成员的录音或起草。");
      return;
    }
    d.edit(member, { reference });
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
  const students = p.slots.filter((m): m is Member => !!m && isStudent(m.id));
  const personalIds = students.map((m) => m.id);
  const librarySaved = s.library.some(
    (x) =>
      libraryKey(x.projectId, x.topicId, x.memberIds) ===
      libraryKey(p.id, p.activeTopicId || "initial", personalIds),
  );
  return (
    <main
      className={clean ? "mars-show clean-shot" : "mars-show"}
      style={
        {
          "--reading-in": readingTimes.fadeIn + "ms",
          "--reading-out": readingTimes.fadeOut + "ms",
        } as React.CSSProperties
      }
      onClickCapture={(e) => {
        const target = e.target as Element;
        if (brainstorm.selected && !target.closest(".idea-panel,.room canvas"))
          closeDetail();
        else if (
          (records || ui.card) &&
          !target.closest(
            ".records,.role-profile,.name-tag,[data-drawer],canvas",
          )
        )
          ui.reading.close();
      }}
    >
      <Room
        themeChoice="mars-dome"
        slots={p.slots}
        showScene={scene}
        showRestore={d.restore}
        cleanShot={clean}
        onSceneReady={setSceneReady}
        brainstorm={brainstorm}
        speaker={speaker}
        messageId={d.playing?.id}
        readingPaused={d.paused}
        thinking={false}
        onHover={ui.hovering}
        onSummary={() => ui.reading.pin("dog")}
        retryModels={retryModels}
        onClick={(i) => {
          if (i < 0) {
            closeDetail();
            ui.clear();
          } else if (p.slots[i]) {
            ui.reading.close();
            ui.setOpened(p.slots[i]!.id);
          }
        }}
        onLoad={setLoading}
      />
      {brainstorm.selected && (
        <IdeaPanel
          idea={brainstorm.selected}
          panelRef={brainstorm.panelRef}
          onClose={closeDetail}
        />
      )}
      <header>
        <div className="project-control">
          <b className="showlabel">脚本演示</b>
          <span>{p.name}</span>
        </div>
        <div className="header-right">
          <span className="status-dot" />
          离线脚本
          <span>{p.slots.filter(Boolean).length} / 4</span>
          <button
            data-drawer
            onClick={() =>
              ui.hover === "dog" ? ui.reading.close() : ui.reading.pin("dog")
            }
          >
            会议纪要
          </button>
          <button
            data-drawer
            aria-expanded={!!ui.card}
            onClick={() => {
              if (ui.card && ui.reading.card?.pinned) ui.closeCard();
              else ui.showCard(ui.card || students[0]?.id || "chen");
            }}
          >
            资料库 ▤
          </button>
          <button
            data-drawer
            aria-expanded={records}
            onClick={() => {
              ui.reading.toggleDrawer("records");
            }}
          >
            发言记录 ☰
          </button>
        </div>
        {!clean && import.meta.env.VITE_BRANCH_TAG && (
          <span className="branch-tag" title="当前运行的开发分支">
            {import.meta.env.VITE_BRANCH_TAG}
          </span>
        )}
      </header>
      <div className="topic">
        <div className="topic-trigger">
          <small>当前讨论问题</small>
          <h1>{p.topic}</h1>
        </div>
      </div>
      <div className="brand">
        <b>共构</b>
        <span>COCREATE / SPATIAL LAB</span>
      </div>
      {!clean && (
        <Controls
          d={d}
          p={p}
          manual={manual}
          setManual={setManual}
          onExit={exitShow}
          onClean={() => setClean(true)}
        />
      )}
      {loading && (
        <div className="loading">
          {loading}
          {loading.includes("人物") && (
            <button onClick={() => setRetryModels((v) => v + 1)}>重试</button>
          )}
        </div>
      )}
      <Roles p={p} d={d} ui={ui} />
      {ui.hover === "dog" && (
        <section
          className="summary"
          data-drawer
          {...ui.reading.cardProps}
          aria-label="会议纪要"
        >
          <ReadingHeader
            reading={ui.reading}
            label={"会议纪要 · " + (updating ? "更新中" : "当前进度")}
          />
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
            <label>讨论要点 · 按发言整理</label>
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
            <button onClick={ui.reading.close}>收起 ×</button>
          </div>
          <button
            disabled={!p.messages.length}
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob(
                  [
                    "脚本演示 · " +
                      p.topic +
                      "\n\n" +
                      p.messages
                        .map(
                          (m) =>
                            m.author.name +
                            "（" +
                            (m.source === "agent" ? "脚本" : "本人") +
                            "） " +
                            m.text,
                        )
                        .join("\n\n"),
                  ],
                  { type: "text/plain;charset=utf-8" },
                ),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "火星科研基地-演示记录.txt";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            导出 TXT
          </button>
          <button onClick={d.reset}>清空并重开</button>
          <p className="muted">脚本演示 · 保留每位参与者的原话</p>
          {!p.messages.length && <p>讨论即将开始</p>}
          {p.messages.map((m) => (
            <article key={m.id}>
              <small>
                {m.author.name} · {m.author.discipline}·{" "}
                {m.source
                  ? {
                      manual: "手动输入",
                      agent: "脚本演示",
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
                        📎 {c.displayTitle}
                      </a>
                    ) : (
                      <span key={c.id}>📎 {c.displayTitle}</span>
                    ),
                  )}
                </div>
              ) : null}
              {students.length > 0 && (
                <button
                  onClick={() => ui.setQuote(ui.quote === m.id ? "" : m.id)}
                >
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
      {(error || s.error) && (
        <div className="error" role="alert">
          {error || s.error}
          <button onClick={() => setError("")}>×</button>
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
