/**
 * ASR 适配层 —— 语音转文字
 *
 * 设计文档 5.1 的结论：主机上跑 faster-whisper（CPU int8），离线、免费。
 * 但这里**不直接依赖** faster-whisper，而是定义一个窄接口，
 * 理由有三：
 *   1. 测试不需要真模型，注入假实现即可验证全流程；
 *   2. 将来换成云端或 GPU 实现，只要满足接口即可，路由层不用改；
 *   3. faster-whisper 是 Python 包，Node 侧只能走子进程，接口化能把这层隔离开。
 *
 * 默认实现通过 Python 调用 tools/asr_worker.py，依赖本机独立的 Python 环境。
 * 未配置时自动降级为"不可用"，由调用方给出友好提示，而不是让服务起不来。
 */

/** 识别结果 */
export interface Transcript {
  text: string;
  /** 识别耗时（毫秒），用于观察延迟是否达标 */
  elapsedMs: number;
  /** 识别出的语言 */
  language?: string;
}

/** 识别失败的原因 */
export type AsrError =
  | "unavailable" // 没有可用的引擎
  | "no_speech" // 没检测到人声
  | "failed"; // 引擎内部错误

export interface AsrResult {
  ok: boolean;
  transcript?: Transcript;
  error?: AsrError;
  /** 给用户看的说明 */
  message?: string;
}

/** ASR 引擎接口。实现它即可接入任意后端。 */
export interface AsrEngine {
  /** 引擎名称，用于日志与状态展示 */
  readonly name: string;
  /** 引擎是否已就绪（模型加载完毕、依赖齐全） */
  available(): boolean;
  /** 识别一段 WAV */
  transcribe(wav: Buffer, opts?: { language?: string }): Promise<AsrResult>;
}

/**
 * 空引擎：部署环境没有 Python 或没装 faster-whisper 时使用。
 * 它永远返回 unavailable，让上层的降级路径保持统一。
 */
export function nullEngine(reason = "未配置语音识别引擎"): AsrEngine {
  return {
    name: "null",
    available: () => false,
    async transcribe() {
      return { ok: false, error: "unavailable", message: reason };
    },
  };
}

/**
 * faster-whisper 引擎。
 *
 * 通过子进程调用 `python3 <script>`，脚本从 stdin 读 WAV、向 stdout 写 JSON。
 * 这样 Node 侧不关心 Python 细节，脚本也可以独立调试：
 *
 *   python3 asr_worker.py < audio.wav
 *   → {"text": "建议用舵机带动耳朵", "language": "zh"}
 *
 * @param pythonPath Python 解释器路径
 * @param scriptPath asr_worker.py 的路径
 * @param model 模型名，推荐 "small" 或 "medium"（中文够用，速度可接受）
 */
export function fasterWhisperEngine(
  pythonPath: string,
  scriptPath: string,
  model = "small",
): AsrEngine {
  const timeoutMs = 20_000;

  return {
    name: `faster-whisper:${model}`,
    available: () => true,
    async transcribe(wav, opts = {}) {
      const started = Date.now();
      const { spawn } = await import("node:child_process");
      return new Promise<AsrResult>((resolve) => {
        let stdout = "";
        let stderr = "";
        let settled = false;

        const done = (r: AsrResult) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(r);
        };

        const timer = setTimeout(() => {
          child.kill();
          done({ ok: false, error: "failed", message: "识别超时" });
        }, timeoutMs);

        const child = spawn(pythonPath, [scriptPath, "--model", model], {
          stdio: ["pipe", "pipe", "pipe"],
          // 必须强制子进程用 UTF-8 输出。
          //
          // Windows 上 Python 默认按系统代码页（中文环境是 GBK）写 stdout，
          // 而这里按 utf8 解析，识别出的中文就会变成一串乱码。
          // PYTHONUTF8=1 让 Python 的 stdio 一律走 UTF-8，
          // PYTHONIOENCODING 再兜一层底（老版本 Python 只认后者）。
          // 同时统一 stderr，出错信息里的中文也能正常显示给学生。
          env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
        });

        child.stdout.on("data", (d: Buffer) => {
          stdout += d.toString("utf8");
        });
        child.stderr.on("data", (d: Buffer) => {
          stderr += d.toString("utf8");
        });

        child.on("error", () => {
          done({ ok: false, error: "unavailable", message: "无法启动识别进程" });
        });

        child.on("close", (code) => {
          if (code !== 0) {
            done({ ok: false, error: "failed", message: stderr.slice(0, 200) || "识别进程异常退出" });
            return;
          }
          try {
            const parsed = JSON.parse(stdout.trim()) as { text?: string; language?: string };
            const text = (parsed.text ?? "").trim();
            if (!text) {
              done({ ok: false, error: "no_speech", message: "没听清，再说一次" });
              return;
            }
            done({
              ok: true,
              transcript: {
                text,
                language: parsed.language ?? opts.language ?? "zh",
                elapsedMs: Date.now() - started,
              },
            });
          } catch {
            done({ ok: false, error: "failed", message: "识别结果解析失败" });
          }
        });

        child.stdin.end(wav);
      });
    },
  };
}

/**
 * 回声引擎：把收到的音频时长转成一句固定文字。
 *
 * **只用于联调与演示**：没有装 faster-whisper 时，用它验证
 * 「录音 → 取 WAV → 上屏」整条链路是否通，而不需要真实识别。
 * 不会假装听懂了内容——返回的文字明确带"联调"字样，
 * 避免被误认为真实识别结果。
 *
 * 开启方式：ASR_ENGINE=mock
 */
export function echoEngine(): AsrEngine {
  return {
    name: "mock-echo",
    available: () => true,
    async transcribe(wav) {
      const started = Date.now();
      const seconds = Math.max(0, (wav.length - 44) / (16000 * 2));
      return {
        ok: true,
        transcript: {
          text: `【联调】收到 ${seconds.toFixed(1)} 秒语音`,
          language: "zh",
          elapsedMs: Date.now() - started,
        },
      };
    },
  };
}

// 仅在服务端显式选用 api 才把真人录音发送到指定转写地址。
// 设备录音和网页录音共用同一份 WAV 校验及识别结果，不提交讨论内容。
function transcriptionApi(env: NodeJS.ProcessEnv): AsrEngine {
  const key = env.ASR_API_KEY?.trim();
  const model = env.ASR_API_MODEL?.trim();
  const endpoint = env.ASR_API_URL?.trim();
  if (!key || !model || !endpoint || !URL.canParse(endpoint))
    return nullEngine("请配置语音转写地址、模型和密钥");
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password)
    return nullEngine("语音转写需要 HTTPS 地址");

  let running = false;
  const recent: number[] = [];
  return {
    name: "api",
    available: () => true,
    async transcribe(wav, opts = {}) {
      const started = Date.now();
      while (recent.length && started - recent[0] >= 60000) recent.shift();
      if (running || recent.length >= 12)
        return { ok: false, error: "failed", message: "语音转写繁忙，请稍后再试或输入文字" };
      running = true;
      recent.push(started);
      try {
        const language = opts.language || "zh";
        const data = new FormData();
        data.set("model", model);
        data.set("language", language);
        data.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "speech.wav");
        const response = await fetch(url, {
          method: "POST",
          headers: { Authorization: "Bearer " + key },
          body: data,
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) {
          await response.body?.cancel();
          throw Error();
        }
        const result = await response.json() as { text?: unknown };
        const text = typeof result.text === "string" ? result.text.trim() : "";
        if (!text) return { ok: false, error: "no_speech", message: "没听清，请重新录音" };
        if (text.length > 2000) throw Error();
        return { ok: true, transcript: { text, language, elapsedMs: Date.now() - started } };
      } catch {
        return { ok: false, error: "failed", message: "语音转写失败，请重新录音或输入文字" };
      } finally {
        running = false;
      }
    },
  };
}

/**
 * 按环境变量选择引擎。
 * - ASR_ENGINE=api 使用独立配置的音频转写服务。
 *
 * - `ASR_ENGINE=faster-whisper` 且 `ASR_PYTHON` / `ASR_SCRIPT` 都有值 → 用 faster-whisper
 * - `ASR_ENGINE=mock` → 回声引擎，验证链路用
 * - 其余情况 → nullEngine（服务照常启动，只是语音输入不可用）
 *
 * 故意做成"配置缺失就降级"而不是抛错：设备层的其余功能
 * （点屏幕、表情、转头、agent 草稿）不该因为没装 Python 而全部瘫痪。
 */
export function engineFromEnv(env: NodeJS.ProcessEnv = process.env): AsrEngine {
  if (env.ASR_ENGINE === "api") return transcriptionApi(env);
  if (env.ASR_ENGINE === "mock") {
    return echoEngine();
  }
  if (env.ASR_ENGINE === "faster-whisper") {
    const python = env.ASR_PYTHON;
    const script = env.ASR_SCRIPT;
    if (python && script) {
      return fasterWhisperEngine(python, script, env.ASR_MODEL || "small");
    }
    return nullEngine("ASR_ENGINE 已设为 faster-whisper，但缺少 ASR_PYTHON 或 ASR_SCRIPT");
  }
  return nullEngine();
}
