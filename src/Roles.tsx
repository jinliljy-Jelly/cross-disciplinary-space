import {SourceLinks} from "./show/SourceLinks";
import {teacherLabel} from "./teacherLabel";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Member, Project } from "./contracts";
import { isStudent, PROFILE_VIEWS } from "./memberLibrary";
import { LibraryPanel } from "./LibraryPanel";
import type { Discussion, Job } from "./useDiscussion";
import { DEMO_ONLY } from "./config";
import { useReading } from "./useReading";
import { RECORD } from "./devices/protocol";

function memberSubtitle(member: Member) {
  const profile = PROFILE_VIEWS[member.id];
  const subtitle = profile?.kind === "academician"
    ? profile.directions[0]?.split("（")[0]
    : profile?.major;
  return subtitle?.trim() || member.discipline;
}

export function useStageUI(p: Project | undefined, idx: number, blocked: boolean) {
  const [opened, setOpened] = useState("");
  const [editing, setEditing] = useState("");
  const [quote, setQuote] = useState("");
  const context = JSON.stringify([p?.id, p?.activeTopicId, p?.slots.map((m) => m?.id)]);
  const reading = useReading(context, idx, blocked, editing);
  const target = reading.card?.id;
  const card = target?.startsWith("profile:") ? target.slice(8) : "";
  function clear() {
    reading.close();
    setOpened("");
    setEditing("");
    setQuote("");
  }
  useLayoutEffect(clear, [context]);
  // 预览保留人物固定状态。固定阅读卡只解除手动展开，发言和编辑仍由各自状态控制。
  useLayoutEffect(() => {
    if (reading.card?.pinned) setOpened("");
  }, [reading.card?.pinned]);
  useEffect(() => {
    if (!opened || blocked) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.isComposing) setOpened("");
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [opened, blocked]);
  return {
    reading, hover: target, hovering: reading.hover,
    opened, setOpened, editing, setEditing, clear, card, quote, setQuote,
    preview: (id: string) => reading.hover("profile:" + id),
    leaveCard: () => reading.hover(null),
    showCard: (id: string) => reading.pin("profile:" + id),
    closeCard: reading.close,
  };
}
type UI = ReturnType<typeof useStageUI>;

function Recording({ job }: { job: Job }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const time = Math.min(
    RECORD.maxMs,
    Math.max(0, now - (job.startedAt ?? now)),
  );
  return (
    <span className={time >= RECORD.warnMs ? "warn" : ""}>
      语音输入中 · {Math.floor(time / 1000)} /{" "}
      {RECORD.maxMs / 1000} 秒
    </span>
  );
}

type BubbleProps = {
  p: Project;
  member: Member;
  index: number;
  d: Discussion;
  ui: UI;
};
function Bubble({ p, member: m, index, d, ui }: BubbleProps) {
  const { id, name } = m;
  const job = d.jobs.get(id);
  const student = isStudent(id);
  const draft = student ? p.drafts?.[id] : undefined;
  const text = draft?.text ?? "";
  const active = d.turn?.memberId === id;
  const playing = d.playing?.author.id === id;
  // 真人发言提交后让剧本继续，避免停在气泡上的指针一直阻塞导师接话。
  const pauseOnHover = playing && (!d.playing?.scriptCue || d.playing.source === "agent");
  const explaining = active && d.turn?.kind === "explain";
  const micBusy = [...d.jobs.values()].some((j) => j.browserMic && j.phase === "recording");
  const mic = (label: string) => student && !DEMO_ONLY && !explaining && (
    <button type="button" disabled={micBusy} onClick={() => void d.record(m)}>{label}</button>
  );
  const auto = job?.phase === "countdown" || job?.phase === "thinking";
  const showActions =
    !job || auto || job.phase === "manual" || job.phase === "error";
  const last = [...p.messages].reverse().find((x) => x.author.id === id);
  const prompt = active
    ? p.messages.find((x) => x.id === d.turn?.trigger)
    : undefined;
  const reference = p.messages.find((x) => x.id === draft?.reference);
  const peers = p.slots.filter((x): x is Member => !!x && d.present(x.id) && x.id !== id);
  const [choosing, choose] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const close = () => {
    ui.setOpened("");
    ui.setEditing("");
    if (ui.hover === String(index)) ui.reading.close();
    choose(false);
  };
  const send = () => {
    if (!auto && !text.trim() && !active) return;
    d.send(m);
    field.current?.blur();
    close();
  };
  const queued = !playing && p.turns?.some(t=>t.post?.author.id===id);
  const pending = job?.phase==="transcribing" ? "识别中…"
    : job?.phase==="generating" || job?.phase==="waiting" ? "思考中…"
    : job?.phase==="draft" && job.deviceDraft ? "思考中…"
    : !job && queued ? "等待发言…" : "";
  const status = job?.phase==="draft" && job.deviceDraft ? "思考中" : playing && !job
    ? "发言中"
    : job
      ? {
          countdown: "待回应",
          thinking: "正在思考",
          manual: "手动接管",
          error: "需要重试",
          draft: "Agent 草稿",
          generating: "正在起草",
          waiting: "准备起草",
          recording: "语音输入中",
          transcribing: "正在识别",
        }[job.phase]
      : p.turns?.some((t) => t.post?.author.id === id)
        ? "已排队"
        : "最近发言";
  const priority =
    active || playing
      ? 3
      : job || ui.editing === id || ui.opened === id
        ? 2
        : 1;
  return (
    <section
      className={"role-bubble speech-" + index}
      data-priority={priority}
      aria-label={name + "发言"}
      data-reading={ui.hover === String(index) && priority === 1 ? ui.reading.cardProps["data-reading"] : undefined}
      onPointerEnter={(e) => {
        if (ui.hover === String(index)) ui.reading.cardProps.onPointerEnter();
        if (pauseOnHover && e.pointerType !== "touch") d.pause();
      }}
      onPointerLeave={() => {
        ui.reading.cardProps.onPointerLeave();
        if (pauseOnHover) d.resume();
      }}
      onFocus={(e) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement
        )
          ui.setEditing(id);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          d.blur(m);
          ui.setEditing((prev) => (prev === id ? "" : prev));
          choose(false);
        }
      }}
    >
      <div className="bubble-title">
        <strong>{name}</strong>
        <span>{playing && d.paused ? "已暂停" : status}</span>
        {showActions && mic("录音")}
        {!active && !playing && !job && (
          <button aria-label="收起气泡" onClick={close}>
            ×
          </button>
        )}
      </div>
      <div
        className="bubble-copy"
        key={job?.result && job.phase === "draft" ? job.requestId : last?.id}
      >
        {job?.phase === "error" && (
          <div className="warn" role="alert">
            {job.error}
          </div>
        )}
        {pending ? <span role="status">{pending}</span>
        : job?.phase==="error" ? null
        : job?.phase === "recording" ? (
          job.browserMic && !job.stop ? "请允许使用麦克风" : <Recording job={job} />
        ) : job?.phase === "draft" ? (
          <div className="student-draft">{job.result?.text}</div>
        ) : (
          <>
            {prompt && (
              <div className="prompt">
                {d.turn?.kind === "direct" ? "回应" : "接续"}{" "}
                {teacherLabel(prompt.author.name)} · {prompt.text}
              </div>
            )}
            {last?.targetId && (
              <b>
                @
                {p.slots.find((r) => r?.id === last.targetId)?.name ??
                  last.targetId}{" "}
              </b>
            )}
            {last?.kind === "explanation" && <b>AI 辅助解释 · </b>}
            {last?.text || (!prompt && "暂无发言")}
            <SourceLinks message={last}/>
            {last?.citations?.map((c) =>
              c.url ? (
                <a key={c.id} href={c.url} target="_blank" rel="noreferrer">
                  {teacherLabel(c.displayTitle)}
                </a>
              ) : (
                <small key={c.id}>{teacherLabel(c.displayTitle)}</small>
              ),
            )}
          </>
        )}
      </div>
      {explaining ? (job?.phase === "error" && <button onClick={() => d.retry(job)}>重试解释</button>) : !student && job?.phase !== "error" ? null : showActions ? (
        <>
          {reference && (
            <button
              className="quote-chip"
              title={reference.text}
              onClick={() => d.edit(m, { reference: undefined })}
            >
              × 引用 · {reference.text.slice(0, 32)}
            </button>
          )}
          {student && choosing && (
            <div className="mention-options">
              {peers.map((x) => (
                <button
                  key={x.id}
                  onClick={() => {
                    d.edit(m, {
                      text: text.replace(/[@＠]$/, ""),
                      targetId: x.id,
                      response: undefined,
                    });
                    choose(false);
                    field.current?.focus();
                  }}
                >
                  @{x.name}
                </button>
              ))}
            </div>
          )}
          <div className="bubble-actions">
            {student && (
              <select
                aria-label={name + "指定回应成员"}
                value={draft?.response ?? draft?.targetId ?? ""}
                onPointerDown={() => d.focus(m)}
                onChange={(e) => {
                  const value = e.target.value;
                  const response = value === "explain" || value === "solo" ? value : undefined;
                  d.edit(m, { response, targetId: response ? undefined : value || undefined });
                  field.current?.focus();
                }}
              >
                <option value="">@全组</option>
                {peers.map((x) => (
                  <option key={x.id} value={x.id}>
                    @{x.name}
                  </option>
                ))}
                <option value="explain">AI 辅助解释</option>
                <option value="solo">仅发言</option>
              </select>
            )}
            {student && (
              <div className="bubble-input">
                <input
                  type="text"
                  maxLength={2000}
                  ref={field}
                  aria-label={name + "发言内容"}
                  placeholder={auto ? "自动回答" : "输入观点…"}
                  value={text}
                  onPointerDown={() => d.focus(m)}
                  onFocus={() => d.focus(m)}
                  onCompositionStart={() => d.focus(m)}
                  onChange={(e) => {
                    const value = e.target.value;
                    d.edit(m, { text: value });
                    choose(value.endsWith("@") || value.endsWith("＠"));
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                    if (e.key === "Escape") {
                      field.current?.blur();
                      close();
                    }
                  }}
                />
                {!(job?.phase === "error" && job.retry) && (
                  <button
                    onClick={() => {
                      ui.setOpened(id);
                      d.ask(m);
                    }}
                  >
                    Agent 起草
                  </button>
                )}
              </div>
            )}
            {job?.phase === "error" && job.retry && (
              <button onClick={() => d.retry(job)}>重试</button>
            )}
            {student && (
              <button
                className="purple"
                disabled={!active && !text.trim()}
                onClick={send}
                aria-label={auto ? "提前确认自动回答" : undefined}
              >
                {auto
                  ? job.phase === "thinking"
                    ? "思考中"
                    : job.seconds
                  : text.trim()
                    ? "发送"
                    : active
                      ? "自动回答"
                      : "发送"}
              </button>
            )}
          </div>
        </>
      ) : (
        job && (
          <div className="bubble-actions">
            <button
              onClick={() => {
                d.cancel(job);
                close();
              }}
            >
              取消
            </button>
            {job.phase === "recording" && job.stop && <button onClick={job.stop}>说完了</button>}
            {job.phase === "draft" && mic("自己说")}

              {job.phase === "draft" && !job.deviceDraft && (
              <button
                className="purple"
                onClick={() => {
                  d.confirm(job);
                  close();
                }}
              >
                确认发送
              </button>
            )}
          </div>
        )
      )}
    </section>
  );
}

export function Roles({
  p,
  d,
  ui,
  manage,
}: {
  p: Project;
  d: Discussion;
  ui: UI;
  manage: (i: number) => void;
}) {
  return (
    <>
      {p.slots.map((m, i) => m && !d.present(m.id) ? null : (
        <div key={i} className={"anchor slot-" + i}>
          {!m ? (
            <button className="empty" onClick={() => manage(i)}>
              ＋ 添加成员
            </button>
          ) : (
            <div
              className={
                "name-tag " +
                (d.playing?.author.id === m.id || d.turn?.memberId === m.id
                  ? "active"
                  : "")
              }
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch") ui.preview(m.id);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== "touch") ui.leaveCard();
              }}
            >
              <button
                className="identity"
                aria-expanded={ui.card === m.id}
                aria-keyshortcuts="ArrowUp"
                onClick={() => ui.showCard(m.id)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp") return;
                  e.preventDefault();
                  ui.closeCard();
                  ui.setOpened(m.id);
                }}
              >
                {m.name}
                <small>{memberSubtitle(m)}</small>
              </button>
              <button
                className="member-menu"
                aria-label={"管理" + m.name}
                title="管理成员"
                onClick={() => {
                  ui.closeCard();
                  manage(i);
                }}
              >
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                  <path d="M10 2h4l.55 2.45 1.9.8 2.15-1.35 2.5 2.5-1.35 2.15.8 1.9L23 11v2l-2.45.55-.8 1.9 1.35 2.15-2.5 2.5-2.15-1.35-1.9.8L14 22h-4l-.55-2.45-1.9-.8L5.4 20.1l-2.5-2.5 1.35-2.15-.8-1.9L1 13v-2l2.45-.55.8-1.9L2.9 6.4l2.5-2.5 2.15 1.35 1.9-.8Z" />
                  <circle cx="12" cy="12" r="3.4" />
                </svg>
              </button>
            </div>
          )}
        </div>
      ))}
      {p.slots.map((m, i) =>
        m && d.present(m.id) &&
        (ui.hover === String(i) ||
          ui.editing === m.id ||
          ui.opened === m.id ||
          d.jobs.has(m.id) ||
          d.turn?.memberId === m.id ||
          d.playing?.author.id === m.id) ? (
          <Bubble key={m.id} member={m} index={i} d={d} p={p} ui={ui} />
        ) : null,
      )}
      {ui.card && (
        <LibraryPanel
          member={ui.card}
          slots={p.slots}
          onSelect={ui.showCard}
          reading={ui.reading}
        />
      )}
    </>
  );
}
