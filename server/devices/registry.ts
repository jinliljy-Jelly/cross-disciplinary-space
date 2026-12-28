/**
 * 设备注册表 —— 谁在线、在什么状态、谁在录音
 *
 * 设计要点（对应设计文档 5.4）：
 * 1. 录音软锁：同一时刻只允许一台设备录音，避免同场两台互相收录。
 *    锁通过广播 peer.recording 让另一台屏幕显示"对方正在说话"。
 * 2. 幂等：设备会重连、会重发，所有上报都带 eventId。重复的 eventId 直接被忽略。
 * 3. 无持久化：设备状态是纯内存的运行时状态，刷新网页不该丢，但服务重启可以丢。
 */

import type { DeviceEmotion, DeviceUiMode, DeviceCommand, DeviceEventType } from "../../src/devices/protocol";

/** 一台设备的运行时状态（不持久化） */
export interface DeviceRecord {
  /** 设备标识，如 "stu-a"、"stu-b" */
  id: string;
  /** 局域网基地址，如 "http://192.168.1.11" */
  baseUrl: string;
  /** 绑定的成员 id（对应 contracts.ts 的 Member.id），用于把设备事件归到人 */
  memberId: string;
  /** 当前 UI 状态 */
  uiMode: DeviceUiMode;
  /** 当前表情 */
  emotion: DeviceEmotion;
  /** 是否正在录音 */
  recording: boolean;
  /** 最近一次心跳/事件的时间戳（ms） */
  lastSeenAt: number;
  /** 在线判定：有最近心跳。离线设备不接受命令，但保留记录以便恢复 */
  online: boolean;
  joined?: boolean;
  probeFailures?: number;
}

/** 设备上报的原始事件（已经从 HTTP body 解析、校验过的最小形状） */
export interface IncomingEvent {
  /** 幂等键，设备生成。缺省时由服务端兜底生成 */
  eventId: string;
  /** 事件类型 */
  event: DeviceEventType;
  /** 设备标识 */
  deviceId: string;
  /** 事件负载 */
  payload?: Record<string, unknown>;
}

/** 推送给浏览器的消息 */
export type DeviceBroadcast =
  /** 设备状态变化（界面据此刷新在线状态、说话指示） */
  | { kind: "device.state"; device: DeviceRecord }
  /** 设备发起的语义事件（送进 DeviceEventBus 的那份） */
  | { kind: "device.event"; event: DeviceEventType; deviceId: string; memberId: string; payload?: Record<string, unknown> }
  /** 录音占用情况变化 */
  | { kind: "lock.changed"; recordingDeviceId: string | null };

type Listener = (message: DeviceBroadcast) => void;

/** 在线判定窗口：超过该时长没收到任何消息即视为离线 */
const OFFLINE_AFTER_MS = 30_000;

export class DeviceRegistry {
  private devices = new Map<string, DeviceRecord>();
  /** 已处理过的 eventId，用于去重。超上限后按插入顺序淘汰最旧的 */
  private seenEvents = new Set<string>();
  private listeners = new Set<Listener>();
  /** 当前持有录音锁的设备 id */
  private recordingDeviceId: string | null = null;

  /** 注册或更新一台设备的静态信息（不改变运行时状态） */
  register(input: { id: string; baseUrl: string; memberId: string }, seen = true): DeviceRecord {
    const existing = this.devices.get(input.id);
    if (existing) {
      existing.baseUrl = input.baseUrl;
      existing.memberId = input.memberId;
      this.touch(existing);
      return existing;
    }
    const record: DeviceRecord = {
      id: input.id,
      baseUrl: input.baseUrl,
      memberId: input.memberId,
      uiMode: "idle",
      emotion: "neutral",
      recording: false,
      lastSeenAt: seen ? Date.now() : 0,
      online: seen,
      ...(!seen ? {probeFailures:0} : {}),
    };
    this.devices.set(record.id, record);
    this.emit({ kind: "device.state", device: { ...record } });
    return record;
  }

  /** 列出所有设备 */
  list(): DeviceRecord[] {
    return [...this.devices.values()].map((d) => ({ ...d }));
  }

  /** 取一台设备 */
  get(id: string): DeviceRecord | undefined {
    const d = this.devices.get(id);
    return d ? { ...d } : undefined;
  }

  /** 该成员绑定的设备 */
  findByMember(memberId: string): DeviceRecord | undefined {
    for (const d of this.devices.values()) {
      if (d.memberId === memberId) return { ...d };
    }
    return undefined;
  }

  /** 当前正在录音的设备 id（无则 null） */
  recordingOwner(): string | null {
    return this.recordingDeviceId;
  }

  /**
   * 接收设备上报的事件，更新状态并广播。
   *
   * @returns 若事件是重复的（eventId 已见过）返回 false，调用方应跳过后续处理
   */
  receive(e: IncomingEvent): boolean {
    if (!this.seenEvents.has(e.eventId)) {
      this.seenEvents.add(e.eventId);
      if (this.seenEvents.size > 2000) {
        const oldest = this.seenEvents.values().next().value;
        if (oldest !== undefined) this.seenEvents.delete(oldest);
      }
    } else {
      // 重复事件：幂等丢弃
      return false;
    }

    const device = this.devices.get(e.deviceId);
    if (!device) return false;

    this.touch(device);
    this.applyEvent(device, e);
    return true;
  }

  setJoined(id: string, joined: boolean) {
    const d = this.devices.get(id);
    if (!d || d.joined === joined) return;
    d.joined = joined;
    if (!joined) {
      d.uiMode = "idle";
      d.recording = false;
      this.releaseLock(id);
    }
    this.emit({ kind: "device.state", device: { ...d } });
  }

  /** 记录一次心跳（设备定时上报，或任何来自设备的消息都算） */
  heartbeat(deviceId: string): boolean {
    const d = this.devices.get(deviceId);
    if (!d) return false;
    this.touch(d);
    return true;
  }

  probeFailed(id:string, since:number) {
    const d=this.devices.get(id);
    if(!d || d.probeFailures===undefined || d.lastSeenAt!==since)return;
    d.probeFailures=Math.min(3,d.probeFailures+1);
    if(d.probeFailures===3)this.sweep();
  }

  /** 标记设备离线（由定时清理调用） */
  sweep(): void {
    const now = Date.now();
    let changed = false;
    for (const d of this.devices.values()) {
      const online = d.probeFailures===undefined
        ? now - d.lastSeenAt < OFFLINE_AFTER_MS
        : d.online && d.probeFailures<3;
      if (online !== d.online) {
        d.online = online;
        changed = true;
        this.emit({ kind: "device.state", device: { ...d } });
      }
    }
    // 离线设备不应继续持有录音锁
    if (changed && this.recordingDeviceId) {
      const owner = this.devices.get(this.recordingDeviceId);
      if (!owner || !owner.online) this.releaseLock(this.recordingDeviceId);
    }
  }

  /**
   * 请求获取录音锁。
   * @returns 获取成功返回 true；已被别的设备占用返回 false
   */
  acquireLock(deviceId: string): boolean {
    if (this.recordingDeviceId && this.recordingDeviceId !== deviceId) return false;
    if (this.recordingDeviceId === deviceId) return true;
    this.recordingDeviceId = deviceId;
    const d = this.devices.get(deviceId);
    if (d) {
      d.recording = true;
      this.emit({ kind: "device.state", device: { ...d } });
    }
    this.emit({ kind: "lock.changed", recordingDeviceId: deviceId });
    return true;
  }

  /** 释放录音锁（只有持有者能释放） */
  releaseLock(deviceId: string): void {
    if (this.recordingDeviceId !== deviceId) return;
    this.recordingDeviceId = null;
    const d = this.devices.get(deviceId);
    if (d) {
      d.recording = false;
      this.emit({ kind: "device.state", device: { ...d } });
    }
    this.emit({ kind: "lock.changed", recordingDeviceId: null });
  }

  /** 订阅广播。返回取消订阅函数 */
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** 主机主动设定设备 UI 状态（下发命令后同步本地状态） */
  setUiMode(deviceId: string, mode: DeviceUiMode): void {
    const d = this.devices.get(deviceId);
    if (!d) return;
    d.uiMode = mode;
    this.emit({ kind: "device.state", device: { ...d } });
  }

  /** 主机主动设定设备表情 */
  setEmotion(deviceId: string, emotion: DeviceEmotion): void {
    const d = this.devices.get(deviceId);
    if (!d) return;
    d.emotion = emotion;
    this.emit({ kind: "device.state", device: { ...d } });
  }

  /** 组装一条给设备下发用的命令列表（此处仅做透传，便于将来加协议转换） */
  static encode(command: DeviceCommand): DeviceCommand {
    return command;
  }

  private touch(d: DeviceRecord): void {
    if(d.probeFailures!==undefined)d.probeFailures=0;
    d.lastSeenAt = Date.now();
    if (!d.online) {
      d.online = true;
      this.emit({ kind: "device.state", device: { ...d } });
    }
  }

  private applyEvent(d: DeviceRecord, e: IncomingEvent): void {
    switch (e.event) {
      case "session.join":
      case "session.leave":
        this.setJoined(d.id, e.event === "session.join");
        break;
      case "record.start": {
        d.uiMode = "recording";
        d.recording = true;
        d.emotion = "neutral";
        this.emit({ kind: "device.state", device: { ...d } });
        // 录音开始即占锁，失败由调用方提示
        this.acquireLock(d.id);
        break;
      }
      case "record.end":
      case "record.cancel": {
        d.uiMode = "idle";
        d.recording = false;
        this.emit({ kind: "device.state", device: { ...d } });
        this.releaseLock(d.id);
        break;
      }
      case "agent.request":
      case "draft.edit": {
        d.uiMode = "draft";
        d.emotion = "doubt";
        this.emit({ kind: "device.state", device: { ...d } });
        break;
      }
      case "draft.send": {
        d.uiMode = "idle";
        d.emotion = "happy";
        this.emit({ kind: "device.state", device: { ...d } });
        break;
      }
      default:
        // 其余事件（draft.nextPage、peer.*）不改变设备状态，只透传给浏览器
        break;
    }

    this.emit({
      kind: "device.event",
      event: e.event,
      deviceId: d.id,
      memberId: d.memberId,
      payload: e.payload,
    });
  }

  private emit(message: DeviceBroadcast): void {
    for (const fn of this.listeners) {
      try {
        fn(message);
      } catch {
        // 单个订阅者异常不影响其他订阅者
      }
    }
  }
}
