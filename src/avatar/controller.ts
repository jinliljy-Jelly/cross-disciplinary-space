import * as T from "three";
import type { AvatarState } from "../contracts";
import type { CharacterHandle } from "./character";
export interface AvatarController {
  setState(state: AvatarState, messageId?: string): void;
  lookAt(target: T.Vector3): void;
  play(action: "nod" | "raise" | "reset"): void;
  update(deltaTime: number, readingPaused?: boolean): void;
  dispose(): void;
}
function pulse(time: number, start: number, peak: number, end: number) {
  return (
    T.MathUtils.smoothstep(time, start, peak) *
    (1 - T.MathUtils.smoothstep(time, peak, end))
  );
}

// 讲解、强调、回应。手肘稍早弯曲，收手时上臂先回落。
const gestures = [
  { reach: 1, bend: 0.92, beat: 0.12, nod: 0.65 },
  { reach: 0.78, bend: 0.84, beat: 0.22, nod: 0.8 },
  { reach: 0.6, bend: 0.76, beat: 0.07, nod: 1 },
];

export class BoneAvatar implements AvatarController {
  private state: AvatarState = "entering";
  private elapsed = 0;
  private speechPose: ReturnType<
    CharacterHandle["controller"]["createSpeechPose"]
  >;
  private messageId?: string;
  private gestureIndex: number;
  private speechTime = 0;
  private phase = Math.random() * 6.28;
  private head?: T.Object3D;
  private rest?: T.Quaternion;
  private yaw = 0;
  private baseY: number;
  private facingYaw: number;
  private lookClamp: number;
  constructor(
    public handle: CharacterHandle,
    options: {
      facingYaw?: number;
      lookClamp?: number;
      tableYaw?: number;
      seat?: number;
    } = {},
  ) {
    this.facingYaw = options.facingYaw ?? 0;
    this.lookClamp = options.lookClamp ?? 0.25;
    this.speechPose = handle.controller.createSpeechPose(options.tableYaw ?? 0);
    this.gestureIndex = (options.seat ?? 0) - 1;
    this.baseY = handle.root.position.y;
    handle.root.traverse((o) => {
      if (/Head$/.test(o.name)) this.head = o;
    });
    this.rest = this.head?.quaternion.clone();
    handle.play("nod");
  }
  setState(s: AvatarState, messageId?: string) {
    if (this.state === s && (s !== "speaking" || this.messageId === messageId))
      return;
    const previous = this.state;
    this.state = s;
    this.messageId = messageId;
    if (s === "speaking") {
      this.speechTime = 0;
      this.gestureIndex = (this.gestureIndex + 1) % gestures.length;
      this.handle.controller.startSpeech();
    } else if (previous === "speaking") {
      this.handle.controller.finishSpeech();
    } else if (previous === "entering") {
      this.handle.controller.resetImmediately();
    }
    if (s === "entering" || s === "leaving") this.elapsed = 0;
    if (s === "entering") this.handle.play("nod");
  }
  lookAt(target: T.Vector3) {
    let delta =
      Math.atan2(
        target.x - this.handle.root.position.x,
        target.z - this.handle.root.position.z,
      ) - this.facingYaw;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.yaw = T.MathUtils.clamp(delta, -this.lookClamp, this.lookClamp);
  }
  play(action: "nod" | "raise" | "reset") {
    this.handle.play(action);
  }
  private speak(dt: number, paused: boolean) {
    const alpha = 1 - Math.exp(-dt * 14);
    if (paused) return this.speechPose(0, 0, 0, alpha);
    this.speechTime += dt;
    const t = this.speechTime;
    const g = gestures[this.gestureIndex];
    const follow = pulse(t, 3.65, 4.32, 5.25);
    const beat = pulse(t, 1.16, 1.47, 1.82);
    const reach = g.reach * (pulse(t, 0.34, 1.08, 2.48) + 0.65 * follow);
    const bend =
      g.bend * (pulse(t, 0.26, 1.1, 2.58) + 0.84 * follow) + g.beat * beat;
    const nod =
      g.nod *
      (pulse(t, 0, 0.21, 0.56) +
        0.6 * beat +
        0.32 * pulse(t, 2.6, 2.9, 3.28) +
        0.5 * follow +
        0.35 * pulse(t, 5.7, 6, 6.48));
    this.speechPose(reach, bend, nod, alpha);
  }
  update(dt: number, readingPaused = false) {
    this.elapsed += Math.max(0, dt);
    if (this.state === "speaking") this.speak(dt, readingPaused);
    else this.handle.update(dt);
    this.handle.root.position.y =
      this.baseY + Math.sin(this.elapsed * 1.4 + this.phase) * 0.008;
    const alpha =
      this.state === "leaving"
        ? Math.max(0, 1 - this.elapsed / 0.5)
        : this.state === "entering"
          ? Math.min(1, this.elapsed / 0.5)
          : 1;
    this.handle.root.traverse((o) => {
      if ((o as T.Mesh).isMesh) {
        const m = o as T.Mesh;
        for (const mat of Array.isArray(m.material)
          ? m.material
          : [m.material]) {
          mat.transparent = alpha < 1;
          mat.opacity = alpha;
        }
      }
    });
    if (
      this.state !== "speaking" &&
      this.head &&
      this.rest &&
      !this.handle.controller.busy
    ) {
      const q = this.rest.clone();
      if (this.state === "thinking")
        q.multiply(
          new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 0.12),
        );
      if (this.state === "listening")
        q.multiply(
          new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), this.yaw),
        );
      this.head.quaternion.slerp(q, 1 - Math.exp(-dt * 6));
    }
  }
  dispose() {
    this.handle.controller.resetImmediately();
    this.handle.dispose();
  }
}
