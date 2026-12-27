import { useEffect, useState } from "react";
import type { Project } from "./contracts";
export function CoreModel({
  project,
  onReady,
}: {
  project: Pick<Project, "id" | "name" | "topic" | "themeChoice" | "sceneDescription"> & {topics?: {title:string}[]};
  onReady: (url: string) => void;
}) {
  const [job, setJob] = useState<any>({ status: "loading" }),
    [error, setError] = useState(""),
    [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    setJob({ status: "loading" });
    async function refresh() {
      try {
        const r = await fetch("/api/tripo/projects/" + project.id);
        if (!r.ok) throw Error();
        const j = await r.json();
        if (stopped) return;
        setJob(j);
        if (j.status === "ready" && j.url) onReady(j.url);
        if (["running", "submitting", "saving"].includes(j.status))
          timer = setTimeout(refresh, 5000);
      } catch {
        if (!stopped) setError("模型服务暂不可用，请刷新重试");
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [project.id, submitting]);
  if (project.themeChoice !== "generated" && job.status === "none") return null;
  return (
    <div className="core-model-status">
      {job.status === "none" ? (
        <>
          <span>一个核心模型 · P1 标准纹理 · 预计 US$0.40</span>
          <button
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              setError("");
              try {
                const r = await fetch("/api/tripo/projects/" + project.id, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    name: project.name,
                    sceneDescription: project.sceneDescription,
                    topic: project.topics?.[0]?.title || project.topic,
                    confirm: true,
                  }),
                });
                const j = await r.json();
                if (!r.ok) throw Error(j.error);
                setJob(j);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            生成核心模型
          </button>
        </>
      ) : job.status === "ready" ? (
        <span>核心模型已保存 · 直接复用</span>
      ) : job.status === "loading" ? null : (
        <span>
          {["unknown", "failed"].includes(job.status)
            ? job.error
            : "核心模型生成中 " + (job.progress || 0) + "% · 可继续讨论"}
          {job.error && !["unknown", "failed"].includes(job.status)
            ? " · " + job.error
            : ""}
        </span>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
