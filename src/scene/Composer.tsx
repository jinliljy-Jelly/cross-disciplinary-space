import { useRef, useState, useEffect } from "react";
import { Room } from "../Room";
import { roster, type Member } from "../contracts";
import { DEMO_ONLY } from "../config";
import { buildScene } from "./builder";
import type { SceneDiagnostic, SceneSpec } from "./spec";
import { exampleSceneV2 } from "./examplesV2";
import {
  advanceProgress,
  beginProgress,
  GenerationProgress,
  recordDuration,
  timeoutMs,
} from "./GenerationProgress";

const unavailable = "无法连接场景服务，请检查后端服务和 API 代理，或返回修改并预览离线示例。";

function sceneFailure(result?: { error?: string; diagnostics?: SceneDiagnostic[] }) {
  const messages = new Set<string>();
  if (result?.error) messages.add(result.error);
  for (const { kind, message } of result?.diagnostics ?? []) {
    if (kind === "error" && !result?.error?.includes(message)) messages.add(message);
  }
  return Error([...messages].join(" ") || unavailable);
}

function previewNotes(warnings: string[], diagnostics: SceneDiagnostic[]) {
  // 接口为旧客户端保留了同文 warnings，修复与遗漏只按诊断展示一次。
  const notices = new Set(warnings);
  const fixed = new Set<string>();
  const missing = new Set<string>();
  for (const { kind, message } of diagnostics) {
    if (kind === "error") throw Error(message);
    notices.delete(message);
    (kind === "missing" ? missing : fixed).add(message);
  }
  const other = [...notices].filter((message) => !message.startsWith("已"));
  return { missing: [...missing], fixed: [...fixed], other, adjusted: notices.size - other.length };
}

export function Composer({
  offline = false,
  name,
  topic,
  description,
  projectId,
  initial,
  minimized,
  onMinimize,
  modelUrl,
  onApply,
  onBack,
}: {
  offline?: boolean;
  name: string;
  topic: string;
  description: string;
  projectId?: string;
  initial?: SceneSpec;
  minimized: boolean;
  onMinimize: (minimized: boolean) => void;
  modelUrl?: string;
  onApply: (spec: SceneSpec) => void;
  onBack: () => void;
}) {
  const [candidate, setCandidate] = useState<SceneSpec | undefined>(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notes, setNotes] = useState<ReturnType<typeof previewNotes>>(),
    [load, setLoad] = useState(""),
    [progress, setProgress] = useState<ReturnType<typeof beginProgress>>();
  const example = DEMO_ONLY || offline;
  const saved = initial && candidate === initial;
  const hasMissing = !!notes?.missing.length;
  const request = useRef(0);
  const controller = useRef<AbortController | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current++;
      controller.current?.abort();
    };
  }, []);
  const slots = useRef<(Member | null)[]>([roster[0], roster[1], roster[2], roster[3]]);
  async function generate() {
    if (busy) return;
    const token = ++request.current;
    const task = new AbortController();
    controller.current = task;
    const timeout = setTimeout(
      () => task.abort(new DOMException("场景生成超过 120 秒，请重试", "TimeoutError")),
      timeoutMs,
    );
    setBusy(true);
    setError("");
    const timing = example ? undefined : beginProgress();
    setProgress(timing);
    try {
      let spec: SceneSpec;
      let feedback: ReturnType<typeof previewNotes>;
      const seed = Math.floor(Math.random() * 2147483647);
      if (example) {
        const text = name + topic + description;
        const kind = /海底|海洋|水下|深海|潜水/.test(text)
          ? "underwater"
          : /穹顶/.test(text)
            ? "mars-dome"
            : /火星|太空/.test(text)
              ? "mars"
              : /生态|庭院|植物/.test(text)
                ? "garden"
                : "museum";
        spec = exampleSceneV2(kind, seed);
        feedback = previewNotes(["离线演示：展示内置的组合场景示例"], []);
      } else {
        const response = await fetch("/api/v1/ai/scene-compose", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/x-ndjson",
          },
          body: JSON.stringify({
            name,
            topic,
            description,
            seed,
            requestId: String(token),
            projectId,
          }),
          signal: task.signal,
        }).catch(() => {
          task.signal.throwIfAborted();
          throw Error(unavailable);
        });
        let result: any;
        const type = response.headers.get("content-type") || "";
        if (response.status === 401) throw Error("登录已过期，请重新登录后生成场景。");
        if (response.status === 404)
          throw Error("当前地址没有场景生成接口。请打开完整版，或返回修改后选择「预览离线示例」。");
        if (type.includes("application/x-ndjson")) {
          if (!response.ok || !response.body) throw Error(unavailable);
          const reader = response.body.getReader(),
            decoder = new TextDecoder();
          let buffer = "";
          const receive = (line: string) => {
            if (!line.trim()) return;
            const event = JSON.parse(line);
            if (event.requestId !== String(token) || event.projectId !== projectId)
              throw Error("场景响应归属不一致");
            if (event.type === "progress" && mounted.current && request.current === token)
              setProgress((prev) => prev && advanceProgress(prev, event.stage, event.repair === true));
            if (event.type === "error") throw sceneFailure(event);
            if (event.type === "result") result = event;
          };
          try {
            while (true) {
              const { done, value } = await reader.read();
              buffer += decoder.decode(value, { stream: !done });
              const lines = buffer.split("\n");
              buffer = lines.pop()!;
              lines.forEach(receive);
              if (done) {
                receive(buffer);
                break;
              }
            }
          } finally {
            reader.releaseLock();
          }
          if (!result) throw Error("场景生成响应不完整，请主动重试");
        } else if (type.includes("application/json")) {
          result = await response.json();
          if (!response.ok) throw sceneFailure(result);
        } else throw Error(unavailable);
        if (result.requestId !== String(token) || result.projectId !== projectId)
          throw Error("场景响应归属不一致");
        spec = result.spec;
        feedback = previewNotes(result.warnings ?? [], result.diagnostics ?? []);
      }
      task.signal.throwIfAborted();
      const built = buildScene(spec);
      built.dispose();
      if (!mounted.current || request.current !== token) return;
      if (timing) recordDuration(performance.now() - timing.started);
      setLoad("");
      setCandidate(spec);
      setNotes(feedback);
    } catch (e) {
      if (mounted.current && request.current === token) {
        if (task.signal.aborted)
          setError(
            task.signal.reason?.name === "TimeoutError" ? task.signal.reason.message : "已取消生成",
          );
        else if (e instanceof SyntaxError) setError("场景服务返回的数据不完整，请重试。");
        else setError((e as Error).message);
      }
      task.abort();
    } finally {
      clearTimeout(timeout);
      if (mounted.current && request.current === token) {
        setBusy(false);
        setProgress(undefined);
      }
    }
  }
  useEffect(() => {
    if (!initial) void generate();
  }, []);
  const meter = progress && (
    <GenerationProgress
      name={name}
      progress={progress}
      compact={minimized}
      onToggle={() => onMinimize(!minimized)}
      onCancel={() => controller.current?.abort()}
    />
  );
  if (minimized) {
    const completion = hasMissing ? "已生成 · 有物体缺失" : "✓ 已生成 100%";
    return (
      <aside className="generation-dock" aria-label="场景任务">
        {meter || (
          <div className="generation compact generation-result" role="status">
            <strong title={name}>{name}</strong>
            <span>{error ? (error === "已取消生成" ? "已取消" : "生成失败") : completion}</span>
            <button className="purple" onClick={() => onMinimize(false)}>
              {error ? "查看详情" : "查看场景"}
            </button>
          </div>
        )}
      </aside>
    );
  }
  let heading = "AI 组合生成";
  if (!busy && candidate) {
    if (error) heading = "上一次可用方案";
    else if (saved) heading = "已保存场景";
    else if (example) heading = "离线组合场景演示";
    else heading = hasMissing ? "AI 已生成 · 有物体缺失" : "AI 生成完成 · 100%";
  }
  return (
    <div className="scrim composer-scrim">
      <section className="scene-composer" role="dialog" aria-label="组合场景预览">
        <div className="composer-head">
          <div>
            <small>{heading}</small>
            <h2>{busy ? "正在生成三维空间" : candidate?.title || "生成并预览场景"}</h2>
          </div>
          <button
            onClick={() => {
              controller.current?.abort();
              onBack();
            }}
          >
            {busy ? "取消并返回修改" : "返回修改"}
          </button>
        </div>
        <div className="scene-preview">
          {meter ? (
            <div className="generation-screen">{meter}</div>
          ) : candidate ? (
            <Room
              preview
              sceneSpec={candidate}
              modelUrl={modelUrl}
              slots={slots.current}
              speaker=""
              thinking={false}
              onHover={() => {}}
              onClick={() => {}}
              onLoad={setLoad}
            />
          ) : (
            <div className="preview-empty">
              <b>让项目想法成为一个空间</b>
              <p>{description}</p>
              <span>生成后可拖动旋转、滚轮缩放，确认后保存。</span>
            </div>
          )}
        </div>
        {busy ? (
          <p className="generation-hint">
            收起后可继续讨论，完成时会提醒你查看。刷新或关闭页面会终止生成。
          </p>
        ) : (
          <>
            <div className="composer-info">
              {error && (
                <p role="alert" className="scene-error">
                  {error}
                  {candidate && " 当前显示的是上一次可用方案。"}
                </p>
              )}
              {hasMissing && (
                <div role="status" className="scene-missing">
                  <strong>部分物体缺失</strong>　可应用当前方案，也可重新生成。
                  {notes?.missing.map((message) => <div key={message}>{message}</div>)}
                </div>
              )}
              {notes?.fixed.map((message) => (
                <div className="scene-fixed" key={message}>{message}</div>
              ))}
              <p>{candidate?.summary || "预览期间不会修改项目，也不会启动成员讨论。"}</p>
              {!example && !busy && (
                <small>每次 AI 生成都会发送项目名称、首个问题和描述，并消耗模型额度。</small>
              )}
              {load && <small>{load}</small>}
              {!!notes?.adjusted && (
                <small>已完成 {notes.adjusted} 处尺寸、落地或布局优化。</small>
              )}
              {notes?.other.map((message) => <small key={message}>{message}</small>)}
              {modelUrl && (
                <small>已生成的 Tripo 核心模型继续复用，组合场景生成不会新增 Tripo 费用。</small>
              )}
            </div>
            <div className="actions">
              <button disabled={busy} onClick={generate}>
                {example ? "重新预览示例" : candidate ? "AI 重新生成" : "AI 生成场景"}
              </button>
              <button
                className="purple"
                disabled={busy || !candidate || /失败|无法|资源不足/.test(load)}
                onClick={() => candidate && onApply(candidate)}
              >
                {projectId ? "应用场景" : "确认并创建项目"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
