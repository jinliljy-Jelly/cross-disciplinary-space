// ProceduralCharacterAdapter：当前程序化动森风格模型（P0/P1 实现）。
// 模型 = 可独立控制的部件层级（头颈 / 躯干 / 双臂 / 双腿 / 面部五官）；
// 姿态每帧由「静止基准 + 动作偏移 × 包络」程序化合成，动作间平滑过渡。
import * as THREE from 'three';
import { CharacterAdapter } from './CharacterAdapter.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// 动作时长表
const ACTION_DUR = {
  wave: 2.2,
  nod: 1.7,
  speak: 2.6,
  point: 2.4,
  idle: Infinity,
};

// ────────────────────────────────────────────────────────────
// 材质工厂（每角色独立实例）
// ────────────────────────────────────────────────────────────
function makeCharMaterials(app) {
  const mat = (color, roughness = 0.82) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
  return {
    skin: mat(app.skin, 0.75),
    hair: mat(app.hair, 0.92),
    coat: mat(app.coat, 0.88),
    pants: mat(app.pants, 0.9),
    shirt: mat('#f4f2ec', 0.85),
    tie: mat(app.tie ?? '#3f6fb5', 0.8),
    turtleneck: mat('#17181c', 0.9),
    dark: mat('#33312e', 0.9),
    white: mat('#fbfaf7', 0.6),
    frame: mat('#6a6866', 0.35),
    nose: mat(new THREE.Color(app.skin).multiplyScalar(0.93).getStyle(), 0.75),
    blush: new THREE.MeshBasicMaterial({ color: '#e8a08a', transparent: true, opacity: 0.42 }),
    lens: new THREE.MeshPhysicalMaterial({
      color: '#dfeef2',
      transparent: true,
      opacity: 0.14,
      roughness: 0.1,
      depthWrite: false,
    }),
  };
}

export class ProceduralCharacterAdapter extends CharacterAdapter {
  constructor(config) {
    super(config);
    this.parts = {};
    this.materials = []; // 全部材质（接入淡入用）
    this.phase = Math.random() * Math.PI * 2;
    this.blinkTimer = 1.5 + Math.random() * 3;
    this.blinking = 0;
    this.headYaw = 0;
    this.headYawTarget = 0;
    this.headPitchCur = 0;
    this.headPitchTarget = 0;
    this.locomotion = { active: false, phase: 0 };
    this.action = { name: config.initialAction ?? 'idle', t: 0, dur: Infinity, data: {} };
    this.appear = null; // 接入动画 { t, dur }
  }

  /** 构建程序化模型（同步） */
  load() {
    const app = this.config.appearance ?? {};
    const m = makeCharMaterials(app);
    const parts = this.parts;
    const meshes = [];
    this.materials = Object.values(m);

    const mesh = (geo, material, x = 0, y = 0, z = 0) => {
      const ms = new THREE.Mesh(geo, material);
      ms.position.set(x, y, z);
      ms.castShadow = true;
      meshes.push(ms);
      return ms;
    };
    const root = this.root;

    // ── 身体枢轴（行走起伏）─────────────────────────────────────
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);
    parts.bodyPivot = bodyPivot;

    for (const [side, key] of [
      [-1, 'legL'],
      [1, 'legR'],
    ]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.125, 0.34, 0);
      const leg = mesh(new THREE.CapsuleGeometry(0.062, 0.16, 4, 10), m.pants, 0, -0.11, 0);
      pivot.add(leg);
      const shoe = mesh(new THREE.SphereGeometry(0.075, 12, 10), m.dark, 0, -0.25, 0.02);
      shoe.scale.set(1, 0.62, 1.3);
      pivot.add(shoe);
      bodyPivot.add(pivot);
      parts[key] = pivot;
    }

    // 躯干（呼吸缩放只作用于躯干组）
    const torsoGrp = new THREE.Group();
    torsoGrp.position.y = 0.52;
    bodyPivot.add(torsoGrp);
    parts.torso = torsoGrp;

    const torso = mesh(new THREE.CapsuleGeometry(0.24, 0.3, 6, 14), m.coat, 0, 0.03, 0);
    torso.scale.set(1, 1, 0.86);
    torsoGrp.add(torso);

    // 服装细节
    if (app.inner === 'shirtTie') {
      const shirt = mesh(new THREE.BoxGeometry(0.17, 0.16, 0.05), m.shirt, 0, 0.19, 0.19);
      shirt.rotation.x = -0.12;
      torsoGrp.add(shirt);
      for (const [side, rz] of [
        [-1, 0.5],
        [1, -0.5],
      ]) {
        const collar = mesh(new THREE.BoxGeometry(0.075, 0.045, 0.045), m.shirt, side * 0.05, 0.27, 0.205);
        collar.rotation.z = rz;
        torsoGrp.add(collar);
      }
      const tie = mesh(new THREE.BoxGeometry(0.062, 0.2, 0.02), m.tie, 0, 0.12, 0.215);
      tie.rotation.x = -0.1;
      torsoGrp.add(tie);
      const knot = mesh(new THREE.BoxGeometry(0.05, 0.045, 0.035), m.tie, 0, 0.235, 0.23);
      torsoGrp.add(knot);
      for (const side of [-1, 1]) {
        const lapel = mesh(new THREE.BoxGeometry(0.08, 0.17, 0.03), m.coat, side * 0.1, 0.17, 0.2);
        lapel.rotation.z = side * 0.32;
        lapel.rotation.x = -0.1;
        torsoGrp.add(lapel);
      }
    } else if (app.inner === 'turtleneck') {
      const neckTurtle = mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.13, 14), m.turtleneck, 0, 0.33, 0);
      torsoGrp.add(neckTurtle);
      const chest = mesh(new THREE.BoxGeometry(0.19, 0.14, 0.06), m.turtleneck, 0, 0.22, 0.185);
      chest.rotation.x = -0.15;
      torsoGrp.add(chest);
      const lapelRing = mesh(new THREE.TorusGeometry(0.135, 0.028, 8, 20, Math.PI), m.coat, 0, 0.27, 0.02);
      lapelRing.rotation.x = Math.PI / 2 - 0.35;
      lapelRing.rotation.z = Math.PI;
      torsoGrp.add(lapelRing);
    } else {
      const hood = mesh(new THREE.TorusGeometry(0.145, 0.055, 8, 18, Math.PI * 0.9), m.coat, 0, 0.3, -0.12);
      hood.rotation.x = Math.PI / 2 + 0.5;
      torsoGrp.add(hood);
      const pocket = mesh(new THREE.BoxGeometry(0.2, 0.09, 0.02), m.coat, 0, -0.05, 0.2);
      torsoGrp.add(pocket);
      for (const side of [-1, 1]) {
        const cord = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6), m.shirt, side * 0.05, 0.16, 0.2);
        cord.rotation.x = 0.15;
        torsoGrp.add(cord);
      }
    }

    // 手臂
    for (const [side, key, foreKey] of [
      [-1, 'armL', 'foreL'],
      [1, 'armR', 'foreR'],
    ]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.26, 0.74, 0);
      shoulder.rotation.z = side * 0.09;
      bodyPivot.add(shoulder);
      parts[key] = shoulder;

      const upper = mesh(new THREE.CapsuleGeometry(0.062, 0.14, 4, 10), m.coat, 0, -0.1, 0);
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.21, 0);
      shoulder.add(elbow);
      parts[foreKey] = elbow;

      const fore = mesh(new THREE.CapsuleGeometry(0.055, 0.12, 4, 10), m.coat, 0, -0.08, 0);
      elbow.add(fore);
      const hand = mesh(new THREE.SphereGeometry(0.068, 12, 10), m.skin, 0, -0.185, 0);
      elbow.add(hand);
    }

    // ── 头颈枢轴（点头 / 转头）──────────────────────────────────
    const headPivot = new THREE.Group();
    headPivot.position.y = 0.9;
    bodyPivot.add(headPivot);
    parts.head = headPivot;

    const headGrp = new THREE.Group();
    headGrp.position.y = 0.22;
    if (app.faceScale) headGrp.scale.set(app.faceScale.x, app.faceScale.y, app.faceScale.z);
    headPivot.add(headGrp);
    parts.headGrp = headGrp;

    const head = mesh(new THREE.SphereGeometry(0.33, 28, 22), m.skin);
    headGrp.add(head);

    // 头发
    const HAIR_R = 0.342;
    if (app.hairStyle === 'fluffy') {
      const cap = mesh(new THREE.SphereGeometry(HAIR_R, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.4), m.hair);
      cap.rotation.x = -0.06;
      headGrp.add(cap);
      const back = mesh(
        new THREE.SphereGeometry(HAIR_R - 0.008, 24, 16, Math.PI * 0.95, Math.PI * 1.1, Math.PI * 0.28, Math.PI * 0.5),
        m.hair,
      );
      headGrp.add(back);
      for (const [fx, fy, fz, s] of [
        [-0.12, 0.24, 0.2, 0.075],
        [0, 0.27, 0.22, 0.085],
        [0.12, 0.24, 0.2, 0.075],
      ]) {
        const puff = mesh(new THREE.SphereGeometry(1, 10, 8), m.hair, fx, fy, fz);
        puff.scale.set(s, s * 0.6, s * 0.65);
        headGrp.add(puff);
      }
    } else if (app.hairStyle === 'shortSide') {
      const cap = mesh(new THREE.SphereGeometry(HAIR_R, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.38), m.hair);
      cap.rotation.x = -0.05;
      headGrp.add(cap);
      const back = mesh(
        new THREE.SphereGeometry(HAIR_R - 0.006, 24, 16, Math.PI * 0.9, Math.PI * 1.2, Math.PI * 0.24, Math.PI * 0.42),
        m.hair,
      );
      headGrp.add(back);
      for (const side of [-1, 1]) {
        const sideburn = mesh(new THREE.BoxGeometry(0.04, 0.1, 0.07), m.hair, side * 0.3, -0.08, 0.05);
        headGrp.add(sideburn);
      }
    } else {
      const cap = mesh(new THREE.SphereGeometry(HAIR_R - 0.004, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.4), m.hair);
      cap.rotation.x = -0.07;
      headGrp.add(cap);
      const back = mesh(
        new THREE.SphereGeometry(HAIR_R - 0.012, 24, 16, Math.PI * 0.92, Math.PI * 1.16, Math.PI * 0.3, Math.PI * 0.36),
        m.hair,
      );
      headGrp.add(back);
    }

    // 面部（统一卡通风格；坐标以头心为原点，+Z 为脸的方向）
    const eyeGeo = new THREE.SphereGeometry(0.052, 12, 10);
    const eyeMeshes = [];
    for (const side of [-1, 1]) {
      const eye = mesh(eyeGeo, m.dark, side * 0.115, 0.04, 0.288);
      eye.scale.set(0.92, 1.35, 0.5);
      headGrp.add(eye);
      eyeMeshes.push(eye);
      const hl = mesh(new THREE.SphereGeometry(0.016, 8, 6), m.white, side * 0.115 + 0.018, 0.075, 0.315);
      headGrp.add(hl);
      const brow = mesh(new THREE.BoxGeometry(0.1, 0.018, 0.02), m.dark, side * 0.115, 0.145, 0.295);
      brow.rotation.z = side * -0.12;
      headGrp.add(brow);
    }
    parts.eyes = eyeMeshes;

    const nose = mesh(new THREE.SphereGeometry(0.024, 10, 8), m.nose, 0, -0.03, 0.328);
    headGrp.add(nose);

    const smile = mesh(new THREE.TorusGeometry(0.048, 0.009, 6, 14, Math.PI * 0.85), m.dark, 0, -0.075, 0.305);
    smile.rotation.z = Math.PI + Math.PI * 0.075;
    headGrp.add(smile);
    parts.mouth = smile;

    const mouthOpen = mesh(new THREE.SphereGeometry(0.05, 10, 8), m.dark, 0, -0.085, 0.29);
    mouthOpen.scale.set(1, 0.05, 0.5);
    headGrp.add(mouthOpen);
    parts.mouthOpen = mouthOpen;

    if (this.config.id === 'student_01') {
      for (const side of [-1, 1]) {
        const blush = mesh(new THREE.CircleGeometry(0.038, 12), m.blush, side * 0.2, -0.06, 0.262);
        blush.rotation.y = side * 0.42;
        headGrp.add(blush);
      }
    }

    if (app.glasses) {
      for (const side of [-1, 1]) {
        const rim = mesh(new THREE.TorusGeometry(0.072, 0.0095, 6, 20), m.frame, side * 0.115, 0.04, 0.322);
        headGrp.add(rim);
        const lens = mesh(new THREE.CircleGeometry(0.068, 18), m.lens, side * 0.115, 0.04, 0.324);
        headGrp.add(lens);
        const temple = mesh(new THREE.BoxGeometry(0.15, 0.013, 0.013), m.frame, side * 0.22, 0.05, 0.17);
        temple.rotation.y = side * -0.45;
        headGrp.add(temple);
      }
      const bridge = mesh(new THREE.BoxGeometry(0.06, 0.014, 0.014), m.frame, 0, 0.085, 0.332);
      headGrp.add(bridge);
    }

    // 身高微调
    if (this.config.scale) root.scale.setScalar(this.config.scale);
    return true;
  }

  /** @returns {boolean} 程序化适配器处理全部六种动作 */
  playAction(name, opts = {}) {
    const dur = opts.duration ?? ACTION_DUR[name] ?? 2;
    this.action = { name, t: 0, dur, data: { ...opts } };
    return true;
  }

  /** 接入动画：整体淡入（材质透明度）+ 轻微缩放，完成后回到 idle */
  playAppear(duration = 1.2) {
    this.appear = { t: 0, dur: Math.max(0.05, duration) };
    this.applyAppear(0);
    return true;
  }

  applyAppear(p) {
    for (const m of this.materials) {
      m.transparent = true;
      m.opacity = p;
      if (p >= 1 && m.transparent) {
        m.transparent = false;
        m.needsUpdate = true;
      }
    }
    const s = (this.config.scale ?? 1) * (0.92 + 0.08 * p);
    this.root.scale.setScalar(s);
  }

  setLocomotion({ active = false, phase = 0 } = {}) {
    this.locomotion = { active, phase };
  }

  setHeadYawTarget(yaw) {
    this.headYawTarget = yaw;
  }

  setHeadPitchTarget(pitch) {
    this.headPitchTarget = pitch;
  }

  update(dt, elapsed) {
    const { parts, action } = this;
    action.t += dt;

    // ── 接入动画：淡入 + 轻微缩放，完成后回 idle ────────────
    if (this.appear) {
      this.appear.t += dt;
      const p = Math.min(this.appear.t / this.appear.dur, 1);
      this.applyAppear(easeInOut(p));
      if (p >= 1) {
        this.appear = null;
        this.playAction('idle');
      }
    }

    // ── 待机基准：呼吸 ───────────────────────────────────────
    const breath = Math.sin(elapsed * 1.7 + this.phase);
    parts.torso.scale.set(1, 1 + breath * 0.016, 1);
    parts.torso.position.y = 0.52 + breath * 0.004;

    // ── 行走步态（位移由 Controller 负责，这里只做四肢摆动）──
    let bobY = damp(parts.bodyPivot.position.y, breath * 0.006, 4, dt);
    let armLx = 0;
    let armRx = 0;
    if (this.locomotion.active) {
      const swing = Math.sin(this.locomotion.phase);
      parts.legL.rotation.x = swing * 0.52;
      parts.legR.rotation.x = -swing * 0.52;
      armLx = -swing * 0.3;
      armRx = swing * 0.3;
      bobY = Math.abs(Math.sin(this.locomotion.phase)) * 0.022;
    } else {
      parts.legL.rotation.x = damp(parts.legL.rotation.x, 0, 8, dt);
      parts.legR.rotation.x = damp(parts.legR.rotation.x, 0, 8, dt);
    }

    // ── 视线（自主轻微转头 + 目标跟踪 + 俯仰）───────────────
    this.headYaw = damp(this.headYaw, this.headYawTarget, 4.5, dt);
    this.headPitchCur = damp(this.headPitchCur, this.headPitchTarget, 4.5, dt);
    let headYaw = this.headYaw;
    let headPitch = this.headPitchCur + breath * 0.018;
    let headRoll = 0;
    let armLz = -0.09;
    let armRz = 0.09;
    let foreLz = 0;
    let foreRz = 0;
    let foreLx = -0.12;
    let foreRx = -0.12;
    let mouthOpen = 0;

    const e = action.name === 'idle' ? 0 : envelope(action.t, action.dur);

    switch (action.name) {
      case 'nod': {
        headPitch += Math.sin(action.t * 5.5) * 0.24 * e;
        break;
      }
      case 'wave': {
        armRz = 0.09 + 2.1 * e;
        foreRz = Math.sin(action.t * 10.5) * 0.5 * e;
        headRoll = 0.07 * e;
        break;
      }
      case 'point': {
        // pitch 可由调用方指定：-1.05 平举前伸，-1.75 近似垂直指向穹顶
        const p = action.data.pitch ?? -1.05;
        armRx = p * e;
        armRz = 0.09 + 0.18 * e;
        foreRx = 0;
        if (p < -1.4) headPitch += 0.3 * e; // 高位指向时同步抬头看向穹顶
        break;
      }
      case 'speak': {
        mouthOpen = Math.min(1, Math.abs(Math.sin(action.t * 8.5)) * 1.4) * e;
        headYaw += Math.sin(action.t * 2.8) * 0.07 * e;
        headPitch += Math.sin(action.t * 4.2) * 0.04 * e;
        parts.torso.rotation.y = Math.sin(action.t * 2.3) * 0.045 * e;
        if (action.data.pointArm) {
          // 边说边指向（P3 分镜：指向穹顶 / 穹顶结构）
          const p = action.data.pitch ?? -1.05;
          armRx = p * e;
          armRz = 0.09 + 0.18 * e;
          foreRx = 0;
          armLx = -0.1 * e;
          armLz = -0.09 - 0.1 * e;
          foreLx = -0.28 * e;
        } else {
          armRx = -0.12 * e;
          armLx = -0.1 * e;
          armRz = 0.09 + 0.1 * e;
          armLz = -0.09 - 0.1 * e;
          foreRx = -0.3 * e;
          foreLx = -0.28 * e;
        }
        break;
      }
      default:
        break;
    }
    if (action.name !== 'speak') parts.torso.rotation.y = damp(parts.torso.rotation.y, 0, 5, dt);

    parts.head.rotation.set(headPitch, headYaw, headRoll);
    parts.armL.rotation.set(armLx, 0, armLz);
    parts.armR.rotation.set(armRx, 0, armRz);
    parts.foreL.rotation.set(foreLx, 0, foreLz);
    parts.foreR.rotation.set(foreRx, 0, foreRz);
    parts.bodyPivot.position.y = bobY;

    // 嘴部（发言开合）
    parts.mouthOpen.scale.set(1, 0.05 + mouthOpen * 0.95, 0.5);
    parts.mouth.visible = mouthOpen < 0.25;

    // ── 眨眼 ────────────────────────────────────────────────
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinking = 0.14;
      this.blinkTimer = 2.2 + Math.random() * 3.5;
    }
    if (this.blinking > 0) {
      this.blinking -= dt;
      for (const eye of parts.eyes) eye.scale.y = 1.35 * Math.max(0.08, Math.abs(this.blinking - 0.07) / 0.07);
    } else {
      for (const eye of parts.eyes) eye.scale.y = 1.35;
    }

    // 动作结束 → 回到待机
    if (action.name !== 'idle' && action.t >= action.dur) {
      this.action = { name: 'idle', t: 0, dur: Infinity, data: {} };
    }
  }
}

function damp(cur, target, lambda, dt) {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

/** 动作包络：起点淡入 / 结尾淡出，避免机械切换 */
function envelope(t, dur, fade = 0.35) {
  return clamp(Math.min(t / fade, (dur - t) / fade), 0, 1);
}
