import { useRef, useState, useEffect } from "react";
import { Room } from "../Room";
import { roster, type Member } from "../contracts";
import { DEMO_ONLY } from "../config";
import { buildScene } from "./builder";
import type { SceneSpec } from "./spec";
import { exampleSceneV2 } from "./examplesV2";
export function Composer({
  offline = false,
  name,
  topic,
  description,
  projectId,
  initial,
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
  modelUrl?: string;
  onApply: (spec: SceneSpec) => void;
  onBack: () => void;
}) {
  const [candidate, setCandidate] = useState<SceneSpec | undefined>(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [warnings, setWarnings] = useState<string[]>([]),
    [load, setLoad] = useState(""),
    [stage, setStage] = useState("planning");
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
  const slots = useRef<(Member | null)[]>([
    roster[0],
    roster[1],
    roster[2],
    roster[3],
  ]);
  async function generate() {
    if (busy) return;
    const token = ++request.current;
    controller.current = new AbortController();
    const timeout = setTimeout(() => controller.current?.abort(), 120000);
    setBusy(true);
    setError("");
    setStage("planning");
    try {
      let spec: SceneSpec;
      let notes: string[] = [];
      const seed = Math.floor(Math.random() * 2147483647);
      if (DEMO_ONLY || offline) {
        const kind = /穹顶/.test(name + description)
          ? "mars-dome"
          : /火星|太空/.test(name + description)
            ? "mars"
            : /生态|庭院|植物/.test(name + description)
              ? "garden"
              : "museum";
        spec = exampleSceneV2(kind, seed);
        notes = ["离线演示：展示内置的组合场景示例"];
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
          signal: controller.current.signal,
        });
        let result: any;
        if (
          response.headers.get("content-type")?.includes("application/x-ndjson")
        ) {
          if (!response.ok || !response.body) throw Error("场景服务不可用");
          const reader = response.body.getReader(),
            decoder = new TextDecoder();
          let buffer = "";
          const receive = (line: string) => {
            if (!line.trim()) return;
            const event = JSON.parse(line);
            if (event.requestId !== String(token))
              throw Error("场景响应归属不一致");
            if (
              event.type === "progress" &&
              mounted.current &&
              request.current === token
            )
              setStage(event.stage);
            if (event.type === "error") throw Error(event.error);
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
        } else result = await response.json();
        if (!response.ok)
          throw Error(
            result.error + (result.details ? "：" + result.details : ""),
          );
        if (
          result.requestId !== String(token) ||
          result.projectId !== projectId
        )
          throw Error("场景响应归属不一致");
        spec = result.spec;
        notes = result.warnings || [];
      }
      const built = buildScene(spec);
      built.dispose();
      if (!mounted.current || request.current !== token) return;
      setLoad("");
      setCandidate(spec);
      setWarnings(notes);
    } catch (e) {
      controller.current?.abort();
      if (mounted.current && request.current === token)
        setError(
          (e as Error).name === "AbortError"
            ? "已取消或超过120秒，请主动重试"
            : (e as Error).message,
        );
    } finally {
      clearTimeout(timeout);
      if (mounted.current && request.current === token) setBusy(false);
    }
  }
  useEffect(() => {
    if (!initial) void generate();
  }, []);
  return (
    <div className="scrim composer-scrim">
      <section
        className="scene-composer"
        role="dialog"
        aria-label="组合场景预览"
      >
        <div className="composer-head">
          <div>
            <small>
              {DEMO_ONLY || offline ? "离线组合场景演示" : "AI 组合生成"}
            </small>
            <h2>{candidate?.title || "生成并预览场景"}</h2>
          </div>
          <button
            onClick={() => {
              controller.current?.abort();
              onBack();
            }}
          >
            返回修改
          </button>
        </div>
        <div className="scene-preview">
          {candidate ? (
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
          {busy && (
            <div className="generation-banner">
              {(
                {
                  planning: "正在规划空间…",
                  modeling: "正在构建模型…",
                  checking: "正在检查布局…",
                  preview: "正在准备预览…",
                } as Record<string, string>
              )[stage] || "正在生成场景…"}
              <button onClick={() => controller.current?.abort()}>
                取消生成
              </button>
            </div>
          )}
        </div>
        <div className="composer-info">
          <p>
            {candidate?.summary || "预览期间不会修改项目，也不会启动成员讨论。"}
          </p>
          {load && <small>{load}</small>}
          {warnings.some((w) => w.startsWith("已")) && (
            <small>
              已完成 {warnings.filter((w) => w.startsWith("已")).length}{" "}
              处尺寸、落地或布局优化。
            </small>
          )}
          {warnings
            .filter((w) => !w.startsWith("已"))
            .map((w, i) => (
              <small key={i}>{w}</small>
            ))}
          {error && (
            <p role="alert" className="scene-error">
              {error}
            </p>
          )}
          {modelUrl && (
            <small>
              已生成的 Tripo 核心模型继续复用，组合场景生成不会新增 Tripo 费用。
            </small>
          )}
        </div>
        <div className="actions">
          <button disabled={busy} onClick={generate}>
            {candidate ? "整体重新生成" : "生成场景"}
          </button>
          <button
            className="purple"
            disabled={busy || !candidate || /失败|无法|资源不足/.test(load)}
            onClick={() => candidate && onApply(candidate)}
          >
            {projectId ? "应用场景" : "确认并创建项目"}
          </button>
        </div>
      </section>
    </div>
  );
}
