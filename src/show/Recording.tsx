import { useEffect, useState } from "react";
import { RECORD } from "../devices/protocol";
import { elapsedMs, type Rehearsal } from "./rehearsal";
import "./recording.css";

type RecordingProps = {
  startedAt?: number;
  simulation?: Rehearsal;
  paused?: boolean;
};

function clock(ms: number) {
  return "00:" + String(Math.floor(ms / 1000)).padStart(2, "0");
}

// 模拟录音只读剧本时钟，暂停或重新定位时不会自行播放。
function simulatedLevel(ms: number) {
  if (ms < 0) return 0;
  const t = ms / 1000;
  const envelope = 0.56 + 0.22 * Math.sin(7 * t) + 0.21 * Math.sin(16 * t);
  return envelope * (0.38 + 0.62 * Math.abs(Math.sin(29 * t)));
}

export function Recording({ startedAt, simulation, paused }: RecordingProps) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (paused || (!simulation && startedAt === undefined)) return;
    const timer = window.setInterval(() => tick(Date.now()), 125);
    return () => window.clearInterval(timer);
  }, [simulation, paused, startedAt]);

  const time = simulation
    ? simulation.recorded || elapsedMs(simulation)
    : now - (startedAt ?? now);
  const ms = Math.max(0, Math.min(RECORD.maxMs, time));
  const warning = ms >= RECORD.warnMs;
  return (
    <div className="voice-meter" data-paused={paused} data-warning={warning}>
      <div className="voice-status">
        {simulation ? (
          <span className="voice-wave" aria-hidden="true">
            {Array.from({ length: 23 }, (_, i) => {
              const distance = Math.abs(i - 11);
              const amplitude = simulatedLevel(ms - distance * 53);
              const shape = 1 - (0.58 * distance) / 11;
              return (
                <i key={i} style={{ height: 3 + 21 * amplitude * shape }} />
              );
            })}
          </span>
        ) : (
          <span>机器人录音中</span>
        )}
        <span className="voice-time">
          {warning
            ? `剩余 ${Math.ceil((RECORD.maxMs - ms) / 1000)} 秒`
            : `${clock(ms)} / ${clock(RECORD.maxMs)}`}
        </span>
      </div>
      <div
        className="voice-track"
        role="progressbar"
        aria-label="录音时长"
        aria-valuenow={Math.floor(ms / 1000)}
        aria-valuemax={RECORD.maxMs / 1000}
      >
        <i style={{ transform: `scaleX(${ms / RECORD.maxMs})` }} />
      </div>
    </div>
  );
}
