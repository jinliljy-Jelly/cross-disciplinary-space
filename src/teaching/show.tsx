import { useState } from "react";
import { type Project } from "../contracts";
import { type Discussion } from "../show/useDiscussion";
import { cues } from "../showData";
import { DEMO_ONLY } from "../config";
import { isStudent } from "../memberLibrary";

function PlaybackSelector({ d, p }: { d: Discussion; p: Project }) {
  const { mode, devices, modeLocked } = d;
  return (
    <div className="playback-selector">
      <div className="playback-options" role="group" aria-label="播放模式">
        <b>播放模式</b>
        <button
          type="button"
          aria-pressed={mode === "simulate"}
          disabled={modeLocked}
          onClick={() => d.changeMode("simulate")}
        >
          模拟播放
        </button>
        {!DEMO_ONLY && (
          <button
            type="button"
            aria-pressed={mode === "device"}
            disabled={modeLocked}
            onClick={() => d.changeMode("device")}
          >
            真机播放
          </button>
        )}
      </div>
      <div className="playback-status" role="status">
        {mode === "simulate" ? (
          "点击「录音」自动演示本句，不开麦。"
        ) : devices === null ? (
          "正在连接机器人服务…"
        ) : devices === "offline" ? (
          "未连接到本机 3001 服务，正在重连…"
        ) : (
          <>
            <span data-ready={devices.asrAvailable === true}>
              {devices.asrAvailable === undefined
                ? "转写状态未知"
                : devices.asrAvailable
                  ? "转写已配置"
                  : "转写未配置"}
            </span>
            {p.slots.map(
              (m) =>
                m &&
                isStudent(m.id) && (
                  <span key={m.id} data-ready={!!devices.online[m.id]}>
                    {m.name} {devices.online[m.id] ? "在线" : "待连接"}
                  </span>
                ),
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function Controls({
  d,
  p,
  manual,
  setManual,
  onClean,
  onExit,
}: {
  d: Discussion;
  p: Project;
  manual: boolean;
  setManual: (v: boolean) => void;
  onClean: () => void;
  onExit: () => void;
}) {
  const [panel, open] = useState(false);
  const {
    n,
    cue,
    busy,
    held: pause,
    hold,
    fast,
    speed,
    playing,
    reset,
    recording: voice,
    running,
    readLine: scripted,
  } = d;
  const warning = p.offCue ? "已记录，未推进。请补说或放行。" : "";
  function go(k: number) {
    d.locate(k);
    open(false);
  }
  const bar = (
    <div className="cuebar">
      <button onClick={() => open(!panel)} className="purple">
        脚本演示 · {n}/{cues.length}
      </button>
      <span className="cueinfo">
        {warning ||
          (voice
            ? "正在接收发言"
            : playing
              ? playing.author.name + " · 发言中"
              : !cue
                ? "本轮结束"
                : pause
                  ? "已暂停"
                  : running
                    ? running.member.name +
                      (running.simulation?.action === "record"
                        ? " · 模拟录音转写"
                        : " · 模拟代笔")
                    : cue.role === "human"
                      ? "等待 " + cue.label + " 发言"
                      : "即将发言 · " + cue.label.split("（")[0])}
      </span>
      {warning && (
        <button onClick={() => go(n + 1)} disabled={busy || voice}>
          放行
        </button>
      )}
      {playing && <button onClick={d.dismiss}>收起本句</button>}
      <button onClick={() => hold(!pause)}>
        {pause ? "继续接话" : "暂停接话"}
      </button>
      <button onClick={() => open(!panel)}> {panel ? "收起" : "场控"} </button>
      {panel && (
        <section className="cuepanel">
          <PlaybackSelector d={d} p={p} />
          <strong>{cue?.act ?? "演示结束"}</strong>
          <p>
            {cue?.label}　{cue?.text}
          </p>
          <div>
            <button
              className="purple"
              disabled={busy || pause || !!running || !cue || d.blocked}
              onClick={scripted}
            >
              代读本句
            </button>
            <button disabled={busy || voice || !cue} onClick={() => go(n + 1)}>
              跳过本句
            </button>
            <button
              onClick={() => {
                reset();
                open(false);
              }}
              disabled={voice}
            >
              重新开始
            </button>
          </div>
          <p>定位到指定发言，保留已有记录</p>
          <select
            aria-label="定位发言"
            disabled={busy || voice}
            value={n}
            onChange={(e) => go(+e.target.value)}
          >
            {cues.map((c, i) => (
              <option key={i} value={i}>
                {i + 1} · {c.label.split("（")[0]} · {c.text.slice(0, 18)}
              </option>
            ))}
            <option value={cues.length}>结束</option>
          </select>
          <p>
            <label>
              <input
                type="checkbox"
                checked={fast}
                onChange={(e) => speed(e.target.checked)}
              />{" "}
              缩短接话间隔
            </label>
            <label>
              <input
                type="checkbox"
                checked={manual}
                onChange={(e) => setManual(e.target.checked)}
              />{" "}
              手动动画 B / G / I
            </label>
          </p>
          <small>
            {d.mode === "device" && "请在对应机器人上点「录音」。"}H
            切换拍摄画面。隐藏场控后按 D 代读，空格暂停或继续。
          </small>
          <div className="show-actions">
            <button type="button" className="purple" onClick={onClean}>
              干净画面 H
            </button>
            <button type="button" onClick={onExit}>
              退出演示
            </button>
          </div>
        </section>
      )}
    </div>
  );
  return bar;
}
