// GLB 人物姿态套件（JS 移植自 人物交付包/src/pose.ts，行为保持一致）。
// 针对 Tripo 生成的 mixamorig 骨架：骨骼名归一化匹配 + 姿态修正配置 +
// nod（点头）/ raise（抬臂）/ reset（回正）三个骨骼动作。
import { Vector3, Quaternion } from 'three';

export const roles = ['neck', 'head', 'rightShoulder', 'rightUpperArm', 'rightForeArm'];

// 与交付包 pose.ts 一致的轴向表（z 映射到 Y 轴为其原始行为）
const axes = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 1, 0) };
const ease = (t) => t * t * (3 - 2 * t);
const normalized = (name) => name.toLowerCase().replace(/^mixamorig\d*[:_]?/, '').replace(/[^a-z0-9]/g, '');

const defaults = {
  neck: { bone: 'Neck', axis: 'x', degrees: 4 },
  head: { bone: 'Head', axis: 'x', degrees: 14 },
  rightShoulder: { bone: 'RightShoulder', axis: 'z', degrees: -12 },
  rightUpperArm: { bone: 'RightArm', axis: 'z', degrees: -140 },
  rightForeArm: { bone: 'RightForeArm', axis: 'x', degrees: -25 },
};

const aliases = {
  neck: ['neck', 'neck1'],
  head: ['head'],
  rightShoulder: ['rightshoulder', 'clavicler', 'rclavicle'],
  rightUpperArm: ['rightarm', 'rightupperarm', 'upperarmr', 'rupperarm'],
  rightForeArm: ['rightforearm', 'rightlowerarm', 'lowerarmr', 'rforearm'],
};

/** 遍历骨骼，按 profile.joints 配置解析实际骨骼名 */
export function mapRig(root) {
  const bones = [];
  root.traverse((o) => {
    if (o.isBone) bones.push(o);
  });
  return Object.fromEntries(
    roles.map((role) => {
      const found = bones.find((b) => aliases[role].includes(normalized(b.name)));
      return [role, { ...defaults[role], bone: found?.name ?? '' }];
    }),
  );
}

/**
 * A-pose 修正（逐臂自动校准）。
 * 问题：Tripo 骨架左右手臂局部轴互为镜像，profile 里左右臂给的是相反符号，
 * 直接套用会让两条手臂转向同一侧（一侧上举、一侧下垂）。
 * 解法：对每个手臂骨骼，实测「正号 / 负号」哪个能让对应手部落到更低位置，
 * 取更低者——与骨架导出约定无关。
 */
export function applyRestPose(root, profile) {
  if (!profile?.restPose) return;
  const bones = new Map();
  root.traverse((o) => {
    if (o.isBone) bones.set(o.name.replace(/^mixamorig\d*[:_]?/i, ''), o);
  });
  const handName = (side) => {
    for (const [clean, bone] of bones) {
      if (clean === `mixamorig${side}Hand` || clean === `${side}Hand`) return bone;
    }
    return null;
  };
  const handY = (side) => {
    const h = handName(side);
    if (!h) return null;
    root.updateMatrixWorld(true);
    const v = new Vector3();
    h.getWorldPosition(v);
    return v.y;
  };
  // 先记录原始四元数，便于逐个试符号
  const entries = [];
  for (const [clean, offset] of Object.entries(profile.restPose)) {
    const bone = bones.get(clean);
    if (bone) entries.push({ bone, offset, clean, raw: bone.quaternion.clone() });
  }
  // 手臂骨骼单独校准（RightForeArm/LeftForeArm 跟随同侧大臂符号）
  const sideOf = (clean) => (clean.startsWith('Right') ? 'Right' : clean.startsWith('Left') ? 'Left' : null);
  const chosen = {};
  for (const e of entries) {
    const side = sideOf(e.clean);
    const isUpper = /Arm$/.test(e.clean) && !/ForeArm$/.test(e.clean);
    if (!side || !isUpper) continue;
    const before = handY(side);
    if (before === null) continue;
    let best = { sign: 1, y: Infinity };
    for (const sign of [1, -1]) {
      e.bone.quaternion.copy(e.raw).multiply(
        new Quaternion().setFromAxisAngle(axes[e.offset.axis], (e.offset.degrees * sign * Math.PI) / 180),
      );
      const y = handY(side);
      if (y !== null && y < best.y) best = { sign, y };
    }
    chosen[side] = best.sign;
    void before;
  }
  // 按校准结果统一应用
  for (const e of entries) {
    const side = sideOf(e.clean);
    const sign = side ? (chosen[side] ?? 1) : 1;
    e.bone.quaternion.copy(e.raw).multiply(
      new Quaternion().setFromAxisAngle(axes[e.offset.axis], (e.offset.degrees * sign * Math.PI) / 180),
    );
  }
  root.updateMatrixWorld(true);
}

/** 骨骼姿态控制器：rest 姿态记录 + nod / raise / reset 三阶段动作 */
export class PoseController {
  constructor(root, config) {
    this.root = root;
    this.config = config;
    this.originals = new Map();
    root.traverse((o) => {
      if (o.isBone) this.originals.set(o, o.quaternion.clone());
    });
    this.stage = null;
    this.next = null;
    this.raised = false;
  }

  joint(role) {
    const boneName = this.config?.[role]?.bone;
    if (!boneName) return undefined;
    const found = this.root.getObjectByName(boneName);
    return found?.isBone ? found : undefined;
  }

  get canNod() {
    return this.joint('head') !== undefined || this.joint('neck') !== undefined;
  }

  get canRaise() {
    return this.joint('rightUpperArm') !== undefined && this.joint('rightForeArm') !== undefined;
  }

  capture() {
    return new Map([...this.originals.keys()].map((b) => [b, b.quaternion.clone()]));
  }

  begin(kind) {
    this.stage = {
      kind,
      elapsed: 0,
      duration: kind === 'reset' ? 0.5 : kind === 'nod' ? 1.2 : 0.8,
      from: this.capture(),
    };
  }

  /** @returns {boolean} 是否成功启动动作 */
  play(kind) {
    if (this.stage || (kind === 'nod' && !this.canNod) || (kind === 'raise' && !this.canRaise)) return false;
    this.next = null;
    if (this.raised && kind !== 'reset') {
      this.next = kind;
      this.begin('reset');
    } else {
      this.begin(kind);
    }
    return true;
  }

  resetImmediately() {
    this.stage = null;
    this.next = null;
    this.raised = false;
    for (const [b, q] of this.originals) b.quaternion.copy(q);
  }

  update(dt) {
    if (!this.stage) return;
    const s = this.stage;
    s.elapsed += Math.max(0, dt);
    const t = Math.min(1, s.elapsed / s.duration);
    if (s.kind === 'reset') {
      for (const [b, rest] of this.originals) b.quaternion.slerpQuaternions(s.from.get(b), rest, ease(t));
    } else {
      const activeRoles = s.kind === 'nod' ? ['neck', 'head'] : ['rightShoulder', 'rightUpperArm', 'rightForeArm'];
      const amount = s.kind === 'nod' ? Math.pow(Math.sin(t * Math.PI * 2), 2) : ease(t);
      for (const role of activeRoles) {
        const b = this.joint(role);
        if (!b) continue;
        const joint = this.config[role];
        const rest = this.originals.get(b);
        const offset = new Quaternion().setFromAxisAngle(axes[joint.axis], (joint.degrees * Math.PI / 180) * amount);
        b.quaternion.copy(rest).multiply(offset);
      }
    }
    if (t === 1) {
      this.raised = s.kind === 'raise';
      if (s.kind === 'reset' || s.kind === 'nod') {
        for (const [b, q] of this.originals) b.quaternion.copy(q);
      }
      this.stage = null;
      if (this.next) {
        const next = this.next;
        this.next = null;
        this.begin(next);
      }
    }
  }
}
