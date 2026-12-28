import { uid } from "../contracts";

export interface StudentEvent {
  kind: "student";
  event: "generate" | "draft" | "sent" | "cancelled" | "error" | "recording" | "transcribing";
  requestId: string;
  memberId: string;
  projectId: string;
  topicId: string;
  text?: string;
}

export interface StudentAction {
  kind: "begin" | "ready" | "cancel" | "confirm";
  memberId: string;
  requestId: string;
  text?: string;
}

export interface Discussion {
  projectId: string;
  topicId: string;
  members: string[];
}

export interface DeviceStatus {
  asrAvailable?: boolean;
  online: Record<string, boolean>;
}
type Device = { memberId: string; online: boolean; joined?: boolean; probeFailures?:number };
type BridgeMessage = StudentEvent
  | { kind: "snapshot"; devices: Device[]; asrAvailable?: boolean }
  | { kind: "device.event"; event: string; memberId: string }
  | { kind: "device.state"; device: Device };

// 同一标签页刷新后仍可收回待确认的草稿，其他页面不会代为写入。
export function connectDeviceBridge(
  discussion: () => Discussion,
  receive: (event: StudentEvent) => void,
  disconnected: () => void,
  onStatus?: (value: DeviceStatus) => void,
) {
  const key = "student-session";
  let sessionId = uid();
  try {
    sessionId = sessionStorage.getItem(key) || sessionId;
    sessionStorage.setItem(key, sessionId);
  } catch { /* 禁止本地存储时只在本页面有效 */ }
  let ws: WebSocket | undefined;
  let closed = false;
  let retry = 0;
  let timer: number;
  const pending = new Map<string, StudentAction>();

  function bind() {
    if (ws?.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify({ kind: "bind", sessionId, ...discussion() }));
  }
  function send(action: StudentAction) {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(action));
      return true;
    }
    if (action.kind !== "begin") pending.set(action.requestId, action);
    return false;
  }
  // 旧服务只透传按钮事件，静默超时的 online=false 不能当成离席。
  const legacy = new Set<string>();
  const expires = new Map<string, number>();
  let status: DeviceStatus = { online: {} };
  function seat(id: string, value: boolean) {
    if (status.online[id] === value) return;
    status = { ...status, online: { ...status.online, [id]: value } };
    onStatus?.(status);
  }
  function legacySeat(id: string, joined: boolean) {
    clearTimeout(expires.get(id));
    expires.delete(id);
    if (joined) expires.set(id, window.setTimeout(() => legacySeat(id, false), 300000));
    seat(id, joined);
  }
  function reconnect() {
    if (!closed) timer = window.setTimeout(open, Math.min(30000, 1000 * 2 ** retry++));
  }
  function open() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    try {
      ws = new WebSocket(protocol + "//" + location.host + "/api/v1/devices/ws");
    } catch {
      reconnect();
      return;
    }
    ws.onopen = () => {
      if (closed) return;
      retry = 0;
      bind();
      pending.forEach(send);
      pending.clear();
    };

    ws.onmessage = ({ data }) => {
      if (closed) return;
      let msg: BridgeMessage;
      try { msg = JSON.parse(data); } catch { return; }
      if (onStatus && msg.kind === "snapshot") {
        legacy.clear();
        for (const d of msg.devices) {
          if (d.probeFailures === undefined && d.joined === undefined) legacy.add(d.memberId);
        }
        for (const [id, t] of expires) if (!legacy.has(id)) {
          clearTimeout(t);
          expires.delete(id);
        }
        status = {
          asrAvailable: msg.asrAvailable,
          online: Object.fromEntries(msg.devices.map((d) => [d.memberId, legacy.has(d.memberId) ? expires.has(d.memberId) : d.online && d.joined === true])),
        };
        onStatus(status);
        return;
      }
      if (msg.kind === "device.event" && legacy.has(msg.memberId)) {
        if (msg.event === "session.leave") legacySeat(msg.memberId, false);
        else if (["session.join", "screen_tap", "record.start", "record.end",
                  "agent.request", "draft.nextPage", "draft.send"].includes(msg.event))
          legacySeat(msg.memberId, true);
        return;
      }
      if (onStatus && msg.kind === "device.state") {
        const { memberId, joined, online } = msg.device;
        if (legacy.has(memberId) && joined === undefined) return;
        legacy.delete(memberId);
        clearTimeout(expires.get(memberId));
        expires.delete(memberId);
        seat(memberId, online && joined === true);
        return;
      }
      if (msg.kind !== "student") return;
      const { projectId, topicId, members } = discussion();
      if (msg.projectId === projectId && msg.topicId === topicId && members.includes(msg.memberId))
        receive(msg);
    };
    ws.onclose = () => {
      if (closed) return;
      disconnected();
      reconnect();
    };
  }
  open();
  window.addEventListener("focus", bind);
  return {
    bind, send,
    close() {
      closed = true;
      expires.forEach(t => clearTimeout(t));
      clearTimeout(timer);
      window.removeEventListener("focus", bind);
      ws?.close();
    },
  };
}
