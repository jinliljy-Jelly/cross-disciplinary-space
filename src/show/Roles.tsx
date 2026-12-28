import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Member, Project } from "../contracts";
import { isStudent, PROFILE_VIEWS } from "../memberLibrary";
import { LibraryPanel } from "../LibraryPanel";
import type { Discussion } from "./useDiscussion";
import { useReading } from "../useReading";
import { Recording } from "./Recording";

function memberSubtitle(member: Member) {
  const profile = PROFILE_VIEWS[member.id];
  const subtitle =
    profile?.kind === "academician"
      ? profile.directions[0]?.split("（")[0]
      : profile?.major;
  return subtitle?.trim() || member.discipline;
}

export function useStageUI(
  p: Project | undefined,
  idx: number,
  blocked: boolean,
) {
  const [opened, setOpened] = useState("");
  const [editing, setEditing] = useState("");
  const [quote, setQuote] = useState("");
  const context = JSON.stringify([
    p?.id,
    p?.activeTopicId,
    p?.slots.map((m) => m?.id),
  ]);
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
    reading,
    hover: target,
    hovering: reading.hover,
    opened,
    setOpened,
    editing,
    setEditing,
    clear,
    card,
    quote,
    setQuote,
    preview: (id: string) => reading.hover("profile:" + id),
    leaveCard: () => reading.hover(null),
    showCard: (id: string) => reading.pin("profile:" + id),
    closeCard: reading.close,
  };
}
type UI = ReturnType<typeof useStageUI>;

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
  const explaining = active && d.turn?.kind === "explain";
  const phase = job?.phase;
  const awaitingVoice = d.awaitingVoice === id;
  const current = student && d.cue?.id === id && d.cue.role !== "mentor";
  const composer = phase === "composer" || phase === "pressAgent";
  const draftVisible = phase === "draft" || phase === "pressConfirm";
  const capturing = phase === "recording" || phase === "pressStop";
  const idle = !job || phase === "manual" || phase === "error";
  const showInput =
    current &&
    !d.playing &&
    !d.turn &&
    !d.blocked &&
    (idle || composer || phase === "pressRecord");
  const mic = (label: string) =>
    current &&
    !explaining && (
      <button
        type="button"
        disabled={
          d.blocked ||
          !!d.playing ||
          !!d.turn ||
          (d.mode === "simulate" && d.held) ||
          phase === "pressRecord" ||
          phase === "pressConfirm"
        }
        onClick={() => d.record(m)}
        data-press={phase === "pressRecord"}
      >
        {label}
      </button>
    );
  const last = playing
    ? d.playing
    : [...p.messages]
        .reverse()
        .find(
          (x) => x.author.id === id && (!x.scriptCue || x.scriptCue <= d.n),
        );
  const prompt = active
    ? p.messages.find((x) => x.id === d.turn?.trigger)
    : undefined;
  const reference = p.messages.find((x) => x.id === draft?.reference);
  const peers = p.slots.filter((x): x is Member => !!x && x.id !== id);
  const [choosing, choose] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const close = () => {
    ui.setOpened("");
    ui.setEditing("");
    if (ui.hover === String(index)) ui.reading.close();
    choose(false);
  };
  const send = () => {
    if (!text.trim()) return;
    d.send(m);
    field.current?.blur();
    close();
  };
  const status = playing
    ? "发言中"
    : job?.simulation && d.frozen
      ? "已暂停"
      : job
        ? {
            manual: job.waitForDevice ? "等待机器人" : "最近发言",
            error: "需要重试",
            composer: "最近发言",
            pressAgent: "最近发言",
            pressRecord: "最近发言",
            draft: "Agent 草稿",
            pressConfirm: "Agent 草稿",
            generating: "正在起草",
            recording: "录音中",
            pressStop: "录音中",
            transcribing: "识别中…",
          }[job.phase]
        : p.turns?.some((t) => t.post?.author.id === id)
          ? "已排队"
          : "最近发言";
  const priority =
    active || playing || awaitingVoice || !idle
      ? 3
      : job || ui.editing === id || ui.opened === id
        ? 2
        : 1;
  return (
    <section
      className={"role-bubble speech-" + index}
      data-priority={priority}
      data-playing={playing}
      data-phase={phase}
      data-frozen={!!job?.simulation && d.frozen}
      aria-label={name + "发言"}
      data-reading={
        ui.hover === String(index) && priority === 1
          ? ui.reading.cardProps["data-reading"]
          : undefined
      }
      onPointerEnter={(e) => {
        if (ui.hover === String(index)) ui.reading.cardProps.onPointerEnter();
        if (playing && e.pointerType !== "touch") d.pause();
      }}
      onPointerLeave={() => {
        ui.reading.cardProps.onPointerLeave();
        if (playing) d.resume();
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
          ui.setEditing((prev) => (prev === id ? "" : prev));
          choose(false);
        }
      }}
    >
      <div className="bubble-title">
        <strong>{name}</strong>
        <span>{playing && d.paused ? "已暂停" : status}</span>
        {!playing && showInput && mic("录音")}
        {!active && !playing && idle && (
          <button
            aria-label="收起气泡"
            onClick={() => {
              d.closeComposer(m);
              close();
            }}
          >
            ×
          </button>
        )}
      </div>
      <div
        className="bubble-copy"
        key={draftVisible ? job?.requestId : last?.id}
      >
        {job && phase === "error" ? (
          <div className="warn" role="alert">
            {job.error}
          </div>
        ) : job?.waitForDevice ? (
          <div role="status">
            请在 {name} 的机器人上点击「录音」。
            {d.devices === "offline"
              ? "语音服务未连接，请检查 3001 服务或切换到模拟播放。"
              : d.devices?.asrAvailable === false
                ? "请先配置语音识别服务。"
                : d.devices && !d.devices.online[id]
                  ? "暂未收到设备信号，请检查机器人连接。"
                  : ""}
          </div>
        ) : job && capturing ? (
          <Recording
            startedAt={job.startedAt}
            simulation={job.simulation}
            paused={!!job.simulation && d.frozen}
          />
        ) : phase === "transcribing" || phase === "generating" ? (
          <div className="processing" role="status">
            {phase === "transcribing" ? "正在识别语音" : "Agent 正在起草"}
            <span aria-hidden="true">•••</span>
          </div>
        ) : draftVisible ? (
          <div className="student-draft">{job?.result?.text}</div>
        ) : (
          <>
            {prompt && (
              <div className="prompt">
                {d.turn?.kind === "direct" ? "回应" : "接续"}{" "}
                {prompt.author.name} · {prompt.text}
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
            {last?.citations?.map((c) =>
              c.url ? (
                <a key={c.id} href={c.url} target="_blank" rel="noreferrer">
                  {c.displayTitle}
                </a>
              ) : (
                <small key={c.id}>{c.displayTitle}</small>
              ),
            )}
          </>
        )}
      </div>
      {!student || playing || explaining ? null : showInput ? (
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
          {choosing && (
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
            <select
              aria-label={name + "指定回应成员"}
              value={draft?.response ?? draft?.targetId ?? ""}
              onPointerDown={() => d.focus(m)}
              onChange={(e) => {
                const value = e.target.value;
                const response = value === "solo" ? value : undefined;
                d.edit(m, {
                  response,
                  targetId: response ? undefined : value || undefined,
                });
                field.current?.focus();
              }}
            >
              <option value="">@全组</option>
              {peers.map((x) => (
                <option key={x.id} value={x.id}>
                  @{x.name}
                </option>
              ))}
              <option value="solo">仅发言</option>
            </select>
            <div className="bubble-input">
              <input
                type="text"
                maxLength={2000}
                ref={field}
                aria-label={name + "发言内容"}
                placeholder="输入观点…"
                value={text}
                onPointerDown={() => d.focus(m)}
                onFocus={() => d.focus(m)}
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
                    d.closeComposer(m);
                    close();
                  }
                }}
              />
              <button
                data-press={phase === "pressAgent"}
                onClick={() => {
                  close();
                  d.ask(m);
                }}
              >
                让 Agent 发言
              </button>
            </div>
            <button className="purple" disabled={!text.trim()} onClick={send}>
              发送
            </button>
          </div>
        </>
      ) : job && !idle && phase !== "pressRecord" ? (
        <div className="bubble-actions">
          <button
            onClick={() => {
              d.cancel(job);
              close();
            }}
          >
            取消
          </button>
          {capturing && job.simulation && (
            <button
              className="purple"
              data-press={phase === "pressStop"}
              onClick={() => d.stopSimulation(job)}
            >
              说完了
            </button>
          )}
          {draftVisible && mic("自己说")}
          {draftVisible && (
            <button
              className="purple"
              data-press={phase === "pressConfirm"}
              onClick={() => {
                d.confirm(job);
                close();
              }}
            >
              确认发送
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}

export function Roles({ p, d, ui }: { p: Project; d: Discussion; ui: UI }) {
  return (
    <>
      {p.slots.map((m, i) => (
        <div key={i} className={"anchor slot-" + i}>
          {m && (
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
            </div>
          )}
        </div>
      ))}
      {p.slots.map((m, i) =>
        m &&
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
