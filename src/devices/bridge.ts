/**
 * 机器人 ↔ 网页的桥接
 *
 * 学生没想好说什么时，会点机器人屏幕上的「Agent」。
 * 固件把这件事发到主机，主机推给浏览器；浏览器用**已有的** reply() 生成发言，
 * 再把文字推回机器人屏幕，由学生确认。
 *
 * 为什么生成逻辑放在网页端：
 * src/ai.ts 里已经有完整的 reply()，连同 offlineReply()（没配 key 时的离线兜底）、
 * 成员人设、filterAutoMention()（@我 的过滤规则）。服务端再实现一遍，
 * 两套 prompt 一定会分叉——网页里生成的发言和机器人上生成的会对不上。
 *
 * 两条路的分工：
 *   录音  → 设备说话，主机转文字入库，设备回待机。**没有草稿确认**
 *   Agent → 网页生成，草稿上屏，**学生确认后才发**
 */

import type { Member, Message } from "../contracts";
import { reply, type Mode } from "../ai";

/** 服务端推来的消息 */
type DeviceMessage =
  | { kind: "snapshot"; devices: unknown[]; recordingDeviceId: string | null }
  | { kind: "device.state"; device: unknown }
  | { kind: "device.event"; event: string; deviceId: string; memberId: string; payload?: unknown }
  | { kind: "transcript"; deviceId: string; memberId: string; text: string; durationMs?: number }
  | { kind: "transcriptFailed"; deviceId: string; memberId: string; message: string; reason?: string }
  | { kind: "close" };

export interface DeviceBridgeOptions {
  /** 取当前讨论快照：话题、历史消息、成员槽位 */
  snapshot: () => { topic: string; messages: Message[]; slots: (Member | null)[] } | null;
  /** AI 模式，与网页现有的 mode 一致 */
  mode: () => Mode;
  /** 生成好的发言推回机器人后回调，便于网页提示"已推送到机器人" */
  onPushed?: (info: { deviceId: string; memberId: string; text: string }) => void;
  /** 出错时回调 */
  onError?: (info: { deviceId: string; memberId: string; message: string }) => void;
  /**
   * 机器人录音识别出了文字。
   *
   * 这条路和 Agent 那条不对称：学生自己说完了，文字直接进对话，
   * **不需要草稿、不需要确认**。识别是在电脑上做的，设备那边早就回待机了。
   */
  onTranscript?: (info: { deviceId: string; memberId: string; text: string; durationMs?: number }) => void;
  /** 录音识别失败。设备侧已被主机拉回待机，这里只负责让网页知道。 */
  onTranscriptFailed?: (info: { deviceId: string; memberId: string; message: string; reason?: string }) => void;
  /**
   * 学生在机器人上点了「发送」，确认这段草稿就是他想说的。
   *
   * 正文由服务端随事件广播下来，不依赖本标签页是否推过草稿，
   * 所以刷新过网页也能正常收到。
   */
  onDraftSent?: (info: { deviceId: string; memberId: string; text: string }) => void;
}

/**
 * 正在为哪台设备生成发言。
 * 学生连点「Agent」时，固件已经发了两次 agent.request，
 * 不去重的话会并行生成两条、再依次推上屏幕，学生看到文字闪变。
 */
const generating = new Set<string>();

/**
 * 监听设备事件。返回取消订阅的函数。
 *
 * 用原生 WebSocket 而不是轮询：agent.request 是瞬时事件，
 * 轮询要么漏要么慢，学生点了「Agent」后盯着屏幕等好几秒是最糟的体验。
 */
export function connectDeviceBridge(opts: DeviceBridgeOptions): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const url = () => {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/api/v1/devices/ws`;
  };

  function scheduleReconnect() {
    if (closed) return;
    // 1s → 2s → 4s … 最多 30s。电脑睡眠唤醒后能自己接回来。
    const delay = Math.min(30_000, 1000 * 2 ** retry++);
    timer = setTimeout(open, delay);
  }

  function open() {
    if (closed) return;
    try {
      ws = new WebSocket(url());
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      retry = 0;
    };

    ws.onmessage = (ev) => {
      let msg: DeviceMessage;
      try {
        msg = JSON.parse(String(ev.data)) as DeviceMessage;
      } catch {
        return;
      }
      if (msg.kind === "device.event" && msg.event === "agent.request") {
        void handleAgentRequest(msg.deviceId, msg.memberId, opts);
        return;
      }
      // 学生在机器人上点了「发送」：草稿得到确认，落成他的一条发言。
      // 正文由服务端随事件一起广播下来——服务端在推草稿时就记下了内容，
      // 所以这里不依赖"本标签页是否推过草稿"，刷新过网页也一样能收到。
      if (msg.kind === "device.event" && msg.event === "draft.send") {
        const text = (msg.payload as { text?: string } | undefined)?.text?.trim();
        if (text) {
          opts.onDraftSent?.({ deviceId: msg.deviceId, memberId: msg.memberId, text });
        }
        return;
      }
      // 录音识别结果：学生自己说的话，直接进网页对话，没有确认环节。
      if (msg.kind === "transcript") {
        const text = msg.text.trim();
        if (text) {
          opts.onTranscript?.({
            deviceId: msg.deviceId,
            memberId: msg.memberId,
            text,
            durationMs: msg.durationMs,
          });
        }
        return;
      }
      if (msg.kind === "transcriptFailed") {
        opts.onTranscriptFailed?.({
          deviceId: msg.deviceId,
          memberId: msg.memberId,
          message: msg.message,
          reason: msg.reason,
        });
      }
    };

    ws.onclose = () => {
      ws = null;
      scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose 会紧跟着触发，重连逻辑统一放在那里
    };
  }

  open();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    ws?.close();
    ws = null;
  };
}

/**
 * 学生点了「Agent」：用网页已有的能力生成一条适合他说的发言，推到机器人屏幕。
 */
async function handleAgentRequest(
  deviceId: string,
  memberId: string,
  opts: DeviceBridgeOptions,
): Promise<void> {
  if (generating.has(deviceId)) return;
  generating.add(deviceId);

  const fail = (message: string) => opts.onError?.({ deviceId, memberId, message });

  try {
    const snap = opts.snapshot();
    if (!snap) {
      fail("还没有打开讨论，无法生成发言");
      return;
    }
    // 找到这台设备绑定的成员。找不到说明网页上的槽位和人设对不上，
    // 与其瞎猜一个人来发言，不如明确报错。
    const member = snap.slots.find((m): m is Member => !!m && m.id === memberId);
    if (!member) {
      fail(`讨论里没有成员 ${memberId}，请先在网页上安排`);
      return;
    }

    // 复用网页已有的 reply()：走的是同一条 AI 服务（或离线兜底），
    // explain=false 表示这是发言，不是术语解释。
    const text = await reply(opts.mode(), {
      member,
      topic: snap.topic,
      text: "",
      messages: snap.messages,
      explain: false,
      discipline: member.discipline,
    });

    const clean = text.trim();
    if (!clean) {
      fail("没有生成出内容");
      return;
    }

    // 把草稿推到机器人屏幕，等学生确认。
    // 学生点「发送」才真正进对话；点麦克风则转回录音用自己的话说。
    const r = await fetch(`/api/v1/devices/${encodeURIComponent(deviceId)}/draft`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: clean }),
    });
    if (!r.ok) {
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      fail(d.error ?? "推送到机器人失败");
      return;
    }
    // 草稿正文由服务端在收到 /draft 时记下，学生点「发送」时随事件广播回来，
    // 所以网页这边不需要自己留副本。
    opts.onPushed?.({ deviceId, memberId, text: clean });
  } catch (e) {
    fail(e instanceof Error ? e.message : "生成发言失败");
  } finally {
    generating.delete(deviceId);
  }
}
