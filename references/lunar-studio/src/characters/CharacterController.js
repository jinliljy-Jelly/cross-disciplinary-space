// CharacterController：角色位置 / 旋转 / 状态 / 移动 / 视线管理（P1.5）。
// 只与 CharacterAdapter 交互，不感知模型是程序化还是 GLB。
import * as THREE from 'three';
import { FLOOR_Y } from './config.js';

const WALK_SPEED = 1.05; // m/s
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

export class CharacterController {
  /**
   * @param config    角色配置（config.js）
   * @param adapter   模型适配器实例
   * @param ctx       { getPosition(id): Vector3|null } —— 跨角色视线 / 指向解析
   */
  constructor(config, adapter, ctx) {
    this.config = config;
    this.adapter = adapter;
    this.root = adapter.root;
    this.cfg = config; // 兼容别名

    const ip = config.initialPosition ?? { x: 0, z: 0 };
    this.root.position.set(ip.x, FLOOR_Y, ip.z);
    this.root.rotation.y = config.initialRotation ?? 0;
    if (config.scale) this.root.scale.setScalar(config.scale);

    this.facing = this.root.rotation.y;
    this.facingTarget = this.facing;
    this.walkTarget = null; // { x, z }
    this.walkSpeed = WALK_SPEED;
    this.walkPhase = 0;
    this.lookTargetId = null;
    this.lookPoint = null; // 世界坐标注视点（如穹顶）
    this.joinLight = null; // 接入时的柔和连接光效
    this.ctx = ctx;
  }

  setPosition(pos) {
    if (!pos) return;
    this.root.position.set(pos.x ?? this.root.position.x, pos.y ?? FLOOR_Y, pos.z ?? this.root.position.z);
    this.walkTarget = null;
  }

  setRotation(yaw) {
    this.root.rotation.y = yaw;
    this.facing = this.facingTarget = yaw;
  }

  setVisible(v) {
    this.root.visible = !!v;
    // 直接显示（非接入动画路径）：恢复材质不透明。
    // GLB 加载后材质处于接入淡入初始态（opacity=0），startAppear → playAppear
    // 会先走这里再重置为 0，顺序安全。
    if (v && this.adapter?.applyAppearOpacity) {
      this.adapter.appear = null;
      this.adapter.applyAppearOpacity(1);
    }
  }

  /** 移动到目标点；duration 给定时按时间推导速度 */
  moveTo(x, z, duration = null) {
    const r = Math.hypot(x, z);
    const s = r > 7.4 ? 7.4 / r : 1; // 限制在穹顶内
    this.walkTarget = { x: x * s, z: z * s };
    this.walkSpeed = duration && duration > 0.05 ? Math.max(0.3, Math.hypot(this.walkTarget.x - this.root.position.x, this.walkTarget.z - this.root.position.z) / duration) : WALK_SPEED;
    this.lookTargetId = null;
    this.adapter.playAction('walk');
  }

  stopWalking() {
    this.walkTarget = null;
    this.adapter.playAction('idle');
  }

  /** 视线目标：角色 id / '__dome__'（看向穹顶中心偏上）/ null 清除 */
  lookAt(targetId) {
    if (targetId === '__dome__') {
      this.lookPoint = { x: 0, y: 5.2, z: 0 };
      this.lookTargetId = null;
    } else {
      this.lookPoint = null;
      this.lookTargetId = targetId ?? null;
    }
  }

  /** 接入：显示分身并播放淡入 + 柔和连接光效 */
  startAppear(duration = 1.2) {
    this.setVisible(true);
    this.adapter.playAppear(duration);
    if (!this.joinLight) {
      this.joinLight = {
        light: new THREE.PointLight(0xffd9ab, 0, 3, 2),
        t: 0,
        dur: duration + 0.5,
      };
    }
    this.joinLight.t = 0;
    this.joinLight.dur = duration + 0.5;
    this.joinLight.light.position.set(0, 1.0, 0);
    this.joinLight.light.intensity = 0;
    if (!this.joinLight.light.parent) this.root.add(this.joinLight.light);
  }

  updateJoinLight(dt) {
    if (!this.joinLight) return;
    const j = this.joinLight;
    j.t += dt;
    // 柔和脉冲：接入时亮起，随后自然衰减
    const p = clamp(j.t / j.dur, 0, 1);
    j.light.intensity = 2.2 * Math.sin(Math.PI * p);
    if (p >= 1) {
      this.root.remove(j.light);
      this.joinLight = null;
    }
  }

  /** @returns {boolean} 动作是否被适配器处理 */
  playAction(name, opts = {}) {
    // point：解析目标方向（世界系 → 相对躯干朝向）
    if (name === 'point' && opts.target && this.ctx.getPosition(opts.target)) {
      const tp = this.ctx.getPosition(opts.target);
      opts.dir = Math.atan2(tp.x - this.root.position.x, tp.z - this.root.position.z);
    }
    const handled = this.adapter.playAction(name, opts);
    if (!handled) {
      console.warn(`[characters] ${this.config.id} 未处理动作 "${name}"，回退 idle`);
      this.adapter.playAction('idle');
    }
    return handled;
  }

  /** 头部世界坐标（供 UI 对话气泡锚定） */
  getHeadWorldPosition(out = { x: 0, y: 0, z: 0 }) {
    const h = 1.32 * (this.config.scale ?? 1);
    out.x = this.root.position.x;
    out.y = this.root.position.y + h;
    out.z = this.root.position.z;
    return out;
  }

  update(dt, elapsed) {
    // ── 移动积分 ────────────────────────────────────────────
    if (this.walkTarget) {
      const p = this.root.position;
      const dx = this.walkTarget.x - p.x;
      const dz = this.walkTarget.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.08) {
        this.walkTarget = null;
        this.adapter.playAction('idle');
      } else {
        const step = Math.min(dist, this.walkSpeed * dt);
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
        this.facingTarget = Math.atan2(dx, dz);
        this.walkPhase += dt * 8.5;
      }
    }
    this.facing = damp(this.facing, this.facingTarget, 6, dt);
    this.root.rotation.y = this.facing;

    // ── 视线解析（世界方向 → 躯干相对偏航 + 俯仰，裁剪到颈部范围）──
    let headYawTarget = 0;
    let headPitchTarget = 0;
    const headY = this.root.position.y + 1.12 * (this.config.scale ?? 1);
    if (this.lookPoint) {
      const dx = this.lookPoint.x - this.root.position.x;
      const dz = this.lookPoint.z - this.root.position.z;
      const dy = this.lookPoint.y - headY;
      let want = Math.atan2(dx, dz) - this.facing;
      want = Math.atan2(Math.sin(want), Math.cos(want));
      headYawTarget = clamp(want, -0.62, 0.62);
      headPitchTarget = clamp(Math.atan2(dy, Math.max(0.5, Math.hypot(dx, dz))), -0.25, 0.75);
    } else if (this.lookTargetId) {
      const tp = this.ctx.getPosition(this.lookTargetId);
      if (tp) {
        let want = Math.atan2(tp.x - this.root.position.x, tp.z - this.root.position.z) - this.facing;
        want = Math.atan2(Math.sin(want), Math.cos(want));
        headYawTarget = clamp(want, -0.62, 0.62);
      }
    }

    // ── 接入光效衰减 ────────────────────────────────────────
    this.updateJoinLight(dt);

    // ── 委托适配器做姿态 / 动画 ─────────────────────────────
    this.adapter.setHeadYawTarget(headYawTarget);
    this.adapter.setHeadPitchTarget(headPitchTarget);
    this.adapter.setLocomotion({ active: !!this.walkTarget, phase: this.walkPhase });
    this.adapter.update(dt, elapsed);
  }
}
