/**
 * Mock 设备 —— 没有硬件也能开发和演示
 *
 * 用途：
 *   1. 网页与主机联调时，不需要两台真机在场；
 *   2. 演示现场真机出故障时的备份；
 *   3. 测试里代替 HTTP 客户端验证命令下发。
 *
 * 它模拟一台 StackChan 的三件事：接收命令、按点击分区上报事件、周期性心跳。
 * 不模拟表情的实际渲染 —— 那是屏幕的事，主机侧只关心状态机。
 */

import { DeviceRegistry } from "./registry";
import { resolveTap, type DeviceEmotion, type DeviceUiMode } from "../../src/devices/protocol";

/** 记录下来的命令，测试用来断言"主机到底下发了什么" */
export interface RecordedCommand {
  at: number;
  type: string;
  detail: string;
}

export class MockDevice {
  readonly id: string;
  readonly memberId: string;
  /** 收到的命令历史（最近 50 条） */
  readonly commands: RecordedCommand[] = [];

  private uiMode: DeviceUiMode = "idle";
  private emotion: DeviceEmotion = "neutral";
  private text = "";
  private page = 0;
  private registry: DeviceRegistry;
  private heartbeatTimer?: NodeJS.Timeout;

  constructor(opts: { id: string; memberId: string; registry: DeviceRegistry; baseUrl?: string }) {
    this.id = opts.id;
    this.memberId = opts.memberId;
    this.registry = opts.registry;
    this.registry.register({
      id: opts.id,
      baseUrl: opts.baseUrl ?? `http://mock-${opts.id}.local`,
      memberId: opts.memberId,
    });
  }

  /** 开始周期性心跳，模拟设备在线 */
  start(intervalMs = 5_000): void {
    this.stop();
    this.heartbeatTimer = setInterval(() => this.registry.heartbeat(this.id), intervalMs);
    this.heartbeatTimer.unref?.();
  }

  /** 停止心跳，设备将因超时被判定离线 */
  stop(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
  }

  /** 当前 UI 状态 */
  get mode(): DeviceUiMode {
    return this.uiMode;
  }

  /** 当前显示的文字与页码 */
  get display(): { text: string; page: number } {
    return { text: this.text, page: this.page };
  }

  /** 当前表情 */
  get currentEmotion(): DeviceEmotion {
    return this.emotion;
  }

  /**
   * 模拟学生点了屏幕上的某个坐标。
   * 走的是与真机完全相同的 resolveTap 分区判定。
   */
  tap(x: number, y: number): boolean {
    const event = resolveTap(this.uiMode, x, y);
    if (!event) return false;
    this.registry.receive({
      eventId: `${this.id}-${event}-${crypto.randomUUID()}`,
      event,
      deviceId: this.id,
      payload: {},
    });
    // 本地状态由 registry 回写，这里同步一份便于断言
    const rec = this.registry.get(this.id);
    if (rec) this.uiMode = rec.uiMode;
    return true;
  }

  /** 模拟学生点了某个按钮（用区域名，比坐标直观） */
  tapButton(name: "speak" | "agent" | "stop" | "edit" | "send" | "nextPage"): boolean {
    const coords: Record<string, [number, number]> = {
      speak: [80, 195],
      agent: [230, 195],
      stop: [160, 200],
      edit: [80, 200],
      send: [230, 200],
      nextPage: [280, 15],
    };
    const c = coords[name];
    return c ? this.tap(c[0], c[1]) : false;
  }

  /** 供上层（例如将来接真实 HTTP 时）记录收到的命令 */
  record(type: string, detail: string): void {
    this.commands.push({ at: Date.now(), type, detail });
    if (this.commands.length > 50) this.commands.shift();

    // 同步本地表现
    if (type === "ui") this.uiMode = detail as DeviceUiMode;
    else if (type === "emotion") this.emotion = detail as DeviceEmotion;
    else if (type === "speech") {
      const m = /text=(.*?)&page=(\d+)/.exec(detail);
      if (m) {
        this.text = decodeURIComponent(m[1]);
        this.page = Number(m[2]);
      }
    }
  }

  /** 最近一条命令 */
  lastCommand(): RecordedCommand | undefined {
    return this.commands.at(-1);
  }
}

/**
 * 一次建好两台 mock 设备（对应两个学生）。
 * 这是最常用的场景：同场演示，stu-a / stu-b 对应 chen / lin。
 */
export function createMockPair(registry: DeviceRegistry): [MockDevice, MockDevice] {
  return [
    new MockDevice({ id: "stu-a", memberId: "chen", registry }),
    new MockDevice({ id: "stu-b", memberId: "lin", registry }),
  ];
}
