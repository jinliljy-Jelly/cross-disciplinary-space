import { Bone, Object3D, Quaternion, Vector3 } from "three";

export const roles = [
  "neck",
  "head",
  "rightShoulder",
  "rightUpperArm",
  "rightForeArm",
] as const;
export type Role = (typeof roles)[number];
export type Axis = "x" | "y" | "z";
export interface JointSetting {
  bone: string;
  axis: Axis;
  degrees: number;
}
export type RigConfig = Record<Role, JointSetting>;
export const defaults: RigConfig = {
  neck: { bone: "Neck", axis: "x", degrees: 4 },
  head: { bone: "Head", axis: "x", degrees: 14 },
  rightShoulder: { bone: "RightShoulder", axis: "z", degrees: -12 },
  rightUpperArm: { bone: "RightArm", axis: "z", degrees: -140 },
  rightForeArm: { bone: "RightForeArm", axis: "x", degrees: -25 },
};
const aliases: Record<Role, string[]> = {
  neck: ["neck", "neck1"],
  head: ["head"],
  rightShoulder: ["rightshoulder", "clavicler", "rclavicle"],
  rightUpperArm: ["rightarm", "rightupperarm", "upperarmr", "rupperarm"],
  rightForeArm: ["rightforearm", "rightlowerarm", "lowerarmr", "rforearm"],
};
const normalized = (name: string) =>
  name
    .toLowerCase()
    .replace(/^mixamorig\d*[:_]?/, "")
    .replace(/[^a-z0-9]/g, "");
export function mapRig(root: Object3D): RigConfig {
  const bones: Bone[] = [];
  root.traverse((o) => {
    if ((o as Bone).isBone) bones.push(o as Bone);
  });
  return Object.fromEntries(
    roles.map((role) => {
      const found = bones.find((b) =>
        aliases[role].includes(normalized(b.name)),
      );
      return [role, { ...defaults[role], bone: found?.name ?? "" }];
    }),
  ) as RigConfig;
}
export function validateConfig(value: unknown, root: Object3D): RigConfig {
  if (!value || typeof value !== "object")
    throw new Error("配置必须是 JSON 对象");
  const input = value as Record<string, unknown>;
  const result = {} as RigConfig;
  for (const role of roles) {
    const joint = input[role] as JointSetting | undefined;
    if (
      !joint ||
      typeof joint.bone !== "string" ||
      !["x", "y", "z"].includes(joint.axis) ||
      !Number.isFinite(joint.degrees) ||
      Math.abs(joint.degrees) > 180
    )
      throw new Error(`${role} 配置无效：角度范围为 -180 至 180 度`);
    if (
      joint.bone &&
      !(root.getObjectByName(joint.bone) as Bone | undefined)?.isBone
    )
      throw new Error(`找不到骨骼：${joint.bone}`);
    result[role] = { ...joint };
  }
  const names = roles.map((r) => result[r].bone).filter(Boolean);
  if (new Set(names).size !== names.length)
    throw new Error("每个角色应映射到不同骨骼");
  return result;
}
const axes = {
  x: new Vector3(1, 0, 0),
  y: new Vector3(0, 1, 0),
  z: new Vector3(0, 0, 1),
};
const ease = (t: number) => t * t * (3 - 2 * t);
export class PoseController {
  private originals = new Map<Bone, Quaternion>();
  private stage: {
    kind: "reset" | "nod" | "raise";
    elapsed: number;
    duration: number;
    from: Map<Bone, Quaternion>;
  } | null = null;
  private next: "nod" | "raise" | null = null;
  raised = false;
  constructor(
    public root: Object3D,
    public config: RigConfig,
  ) {
    root.traverse((o) => {
      if ((o as Bone).isBone)
        this.originals.set(o as Bone, o.quaternion.clone());
    });
  }
  get busy() {
    return this.stage !== null;
  }
  get canNod() {
    return this.joint("head") !== undefined || this.joint("neck") !== undefined;
  }
  get canRaise() {
    return (
      this.joint("rightUpperArm") !== undefined &&
      this.joint("rightForeArm") !== undefined
    );
  }
  private joint(role: Role) {
    const found = this.root.getObjectByName(this.config[role].bone);
    return (found as Bone | undefined)?.isBone ? (found as Bone) : undefined;
  }
  private capture() {
    return new Map(
      [...this.originals.keys()].map((b) => [b, b.quaternion.clone()]),
    );
  }
  private begin(kind: "reset" | "nod" | "raise") {
    this.stage = {
      kind,
      elapsed: 0,
      duration: kind === "reset" ? 0.5 : kind === "nod" ? 1.2 : 0.8,
      from: this.capture(),
    };
  }
  play(kind: "nod" | "raise" | "reset") {
    if (
      this.busy ||
      (kind === "nod" && !this.canNod) ||
      (kind === "raise" && !this.canRaise)
    )
      return false;
    this.next = null;
    if (this.raised && kind !== "reset") {
      this.next = kind;
      this.begin("reset");
    } else this.begin(kind);
    return true;
  }
  resetImmediately() {
    this.stage = null;
    this.next = null;
    this.raised = false;
    for (const [b, q] of this.originals) b.quaternion.copy(q);
  }
  update(dt: number) {
    if (!this.stage) return;
    const s = this.stage;
    s.elapsed += Math.max(0, dt);
    const t = Math.min(1, s.elapsed / s.duration);
    if (s.kind === "reset") {
      for (const [b, rest] of this.originals)
        b.quaternion.slerpQuaternions(s.from.get(b)!, rest, ease(t));
    } else {
      const active: Role[] =
        s.kind === "nod"
          ? ["neck", "head"]
          : ["rightShoulder", "rightUpperArm", "rightForeArm"];
      const amount =
        s.kind === "nod" ? Math.pow(Math.sin(t * Math.PI * 2), 2) : ease(t);
      for (const role of active) {
        const b = this.joint(role);
        if (!b) continue;
        const joint = this.config[role];
        const rest = this.originals.get(b)!;
        const offset = new Quaternion().setFromAxisAngle(
          axes[joint.axis],
          ((joint.degrees * Math.PI) / 180) * amount,
        );
        b.quaternion.copy(rest).multiply(offset);
      }
    }
    if (t === 1) {
      this.raised = s.kind === "raise";
      if (s.kind === "reset" || s.kind === "nod")
        for (const [b, q] of this.originals) b.quaternion.copy(q);
      this.stage = null;
      if (this.next) {
        const next = this.next;
        this.next = null;
        this.begin(next);
      }
    }
  }
}
