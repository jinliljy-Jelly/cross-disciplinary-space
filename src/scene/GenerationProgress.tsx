import { useEffect, useState } from "react";
import "./generation.css";

export const timeoutMs = 120000;
const historyKey = "spatial:scene-duration-ms";
const stages = [
  {
    id: "planning",
    label: "空间规划",
    message: "正在理解项目内容与规划空间",
    from: 0,
    to: 15,
    seconds: 5,
  },
  {
    id: "modeling",
    label: "场景建模",
    message: "正在构建建筑、环境与主题物体",
    from: 15,
    to: 90,
    seconds: 28,
  },
  {
    id: "checking",
    label: "布局检查",
    message: "正在检查物体位置与人物视野",
    from: 90,
    to: 96,
    seconds: 1,
  },
  { id: "preview", label: "渲染预览", message: "正在准备三维场景", from: 96, to: 99, seconds: 1 },
];

function durations(): number[] {
  try {
    const values = JSON.parse(localStorage.getItem(historyKey) || "[]");
    if (Array.isArray(values))
      return values.filter((n) => Number.isFinite(n) && n > 0 && n <= timeoutMs).slice(-10);
  } catch {
    /* 浏览器可禁用本地存储 */
  }
  return [];
}

export function recordDuration(ms: number) {
  try {
    localStorage.setItem(historyKey, JSON.stringify([...durations(), ms].slice(-10)));
  } catch {
    /* 耗时统计不影响生成 */
  }
}

export function beginProgress() {
  const sorted = durations().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = !sorted.length
    ? 35000
    : sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  const started = performance.now();
  return {
    started,
    since: started,
    index: 0,
    repairing: false,
    estimate: Math.ceil(median / 1000),
  };
}

type Progress = ReturnType<typeof beginProgress>;

export function advanceProgress(previous: Progress, id: string, repair: boolean) {
  const index = stages.findIndex((s) => s.id === id);
  // 布局校验失败后服务端回到建模；重试期间保留已达到的进度。
  if (index <= previous.index) return repair ? { ...previous, repairing: true } : previous;
  return { ...previous, index, since: performance.now(), repairing: repair };
}

function clock(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export function GenerationProgress({
  name,
  progress,
  compact,
  onToggle,
  onCancel,
}: {
  name: string;
  progress: Progress;
  compact: boolean;
  onToggle: () => void;
  onCancel: () => void;
}) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const { started, since, estimate, index, repairing } = progress;
  const stage = stages[index];
  const elapsed = Math.floor(Math.max(0, now - started) / 1000);
  const remaining = estimate - elapsed;
  const limit = Math.max(0, timeoutMs / 1000 - elapsed);
  const fraction = Math.max(0, now - since) / ((1000 * stage.seconds * estimate) / 35);
  const percent = Math.round(stage.from + (stage.to - stage.from) * (1 - Math.exp(-1.8 * fraction)));
  const status = repairing ? "正在优化场景结构" : stage.message;

  return (
    <div className={compact ? "generation compact" : "generation"}>
      <div className="generation-title">
        <strong title={name}>{name}</strong>
        <span>
          {remaining > 0 ? "预计还需 " : "距等待上限 "}
          <b>{clock(remaining > 0 ? remaining : limit)}</b>
        </span>
      </div>
      <div className="generation-meter">
        <progress value={percent} max={100} aria-label="预计生成进度" />
        <span>约 {percent}%</span>
      </div>
      {!compact && (
        <ol>
          {stages.map((s, i) => (
            <li key={s.id} data-state={i < index ? "done" : i === index ? "current" : "next"}>
              <i>{i < index ? "✓" : i + 1}</i>
              {s.label}
            </li>
          ))}
        </ol>
      )}
      <div className="generation-detail" role="status">
        {remaining <= 0 && "已超过预计时间，"}
        {status}
      </div>
      <div className="generation-controls">
        <span>已等待 {elapsed} 秒</span>
        <button onClick={onCancel}>取消生成</button>
        <button className="purple" onClick={onToggle}>
          {compact ? "展开" : "收起并继续讨论"}
        </button>
      </div>
    </div>
  );
}
