import * as T from "three";
import type { AvatarState } from "../contracts";
import type { CharacterHandle } from "./character";
export interface AvatarController {
  setState(state: AvatarState): void;
  lookAt(target: T.Vector3): void;
  play(action: "nod" | "raise" | "reset"): void;
  update(deltaTime: number): void;
  dispose(): void;
}
export class BoneAvatar implements AvatarController {
  private state: AvatarState = "entering";
  private elapsed = 0;
  private phase = Math.random() * 6.28;
  private head?: T.Object3D;
  private rest?: T.Quaternion;
  private yaw = 0;
  private baseY: number;
  private facingYaw: number;
  private lookClamp: number;
  constructor(
    public handle: CharacterHandle,
    options: { facingYaw?: number; lookClamp?: number } = {},
  ) {
    this.facingYaw = options.facingYaw ?? 0;
    this.lookClamp = options.lookClamp ?? 0.25;
    this.baseY = handle.root.position.y;
    handle.root.traverse((o) => {
      if (/Head$/.test(o.name)) this.head = o;
    });
    this.rest = this.head?.quaternion.clone();
    handle.play("nod");
  }
  setState(s: AvatarState) {
    if (this.state === s) return;
    this.state = s;
    this.elapsed = 0;
    this.handle.controller.resetImmediately();
    if (s === "speaking") this.handle.play("raise");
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
  update(dt: number) {
    this.elapsed += Math.max(0, dt);
    this.handle.update(dt);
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
    if (this.head && this.rest && !this.handle.controller.busy) {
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
