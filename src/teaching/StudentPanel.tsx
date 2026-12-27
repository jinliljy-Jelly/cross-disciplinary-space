import { useEffect, useState } from "react";
import { DEMO_ONLY } from "../config";
import type { Member } from "./contracts";
import type { useStudentSpeech } from "./devices/useStudentSpeech";
import { RECORD } from "../devices/protocol";

function RecordingTime({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = Math.min(RECORD.maxMs, now - start);
  return (
    <div className={elapsed >= RECORD.warnMs ? "record-time warning" : "record-time"}>
      <progress value={elapsed} max={RECORD.maxMs} />
      <span>{Math.floor(elapsed / 1000)} / {RECORD.maxMs / 1000} 秒</span>
    </div>
  );
}

export function StudentPanel({ member, speech, slot }: {
  slot?: number;
  member: Member;
  speech: ReturnType<typeof useStudentSpeech>;
}) {
  const [text, setText] = useState("");
  const job = speech.states[member.id];
  const error = speech.errors[member.id];
  const micBusy = Object.values(speech.states).some((other) =>
    other.phase === "permission" || other.phase === "recording");
  const record = (label: string) => !DEMO_ONLY && (
    <button disabled={micBusy} onClick={() => void speech.record(member)}>{label}</button>
  );
  return (
    <section className={slot === undefined ? "student-panel" : "student-panel speech-" + slot} aria-label={member.name + "发言"}>
      <div className="panel-title">
        <h3>{member.name} <small>{member.discipline}</small></h3>
        <button aria-label="收起发言面板" onClick={() => speech.setPanel("")}>×</button>
      </div>
      {!job ? (
        <>
          {error && <p role="alert">{error}</p>}
          <div className="student-actions">
            {record("录音")}
            <button className="purple" onClick={() => speech.ask(member)}>{slot === undefined ? "Agent 起草" : "让 Agent 发言"}</button>
          </div>
          <form onSubmit={(event) => {
            event.preventDefault();
            speech.send(member, text);
          }}>
            <textarea aria-label="自己的发言" placeholder="输入自己的观点…" rows={2}
              onKeyDown={event => {
                if (slot !== undefined && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (text.trim()) event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} />
            <button type="submit" disabled={!text.trim()}>发送</button>
          </form>
        </>
      ) : job.phase === "draft" ? (
        <>
          <small>Agent 草稿 · 等待确认</small>
          <p className="student-draft">{job.text}</p>
          <div className="student-actions">
            <button onClick={() => speech.cancel(job)}>取消</button>
            {record("自己说")}
            <button className="purple" onClick={() => speech.confirm(job)}>确认发送</button>
          </div>
        </>
      ) : (
        <>
          <p role="status">{{
            waiting: "正在准备…", generating: "Agent 正在思考…",
            permission: "请允许浏览器使用麦克风", recording: job.stop ? "录音中" : "机器人录音中",
            transcribing: "正在识别语音…",
          }[job.phase]}</p>
          {job.phase === "recording" && job.startedAt && <RecordingTime start={job.startedAt} />}
          <div className="student-actions">
            <button onClick={() => speech.cancel(job)}>取消</button>
            {job.phase === "recording" && job.stop &&
              <button className="purple" onClick={job.stop}>说完了</button>}
          </div>
        </>
      )}
    </section>
  );
}
