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
type Device = { memberId: string; online: boolean };
type BridgeMessage = StudentEvent
  | { kind: "snapshot"; devices: Device[]; asrAvailable?: boolean }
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
    let status: DeviceStatus = { online: {} };
    ws.onmessage = ({ data }) => {
      if (closed) return;
      let msg: BridgeMessage;
      try { msg = JSON.parse(data); } catch { return; }
      if (onStatus && msg.kind === "snapshot") {
        status = {
          asrAvailable: msg.asrAvailable,
          online: Object.fromEntries(msg.devices.map((d) => [d.memberId, d.online])),
        };
        onStatus(status);
        return;
      }
      if (onStatus && msg.kind === "device.state") {
        const { memberId, online } = msg.device;
        if (status.online[memberId] !== online) {
          status = { ...status, online: { ...status.online, [memberId]: online } };
          onStatus(status);
        }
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
      clearTimeout(timer);
      window.removeEventListener("focus", bind);
      ws?.close();
    },
  };
}
