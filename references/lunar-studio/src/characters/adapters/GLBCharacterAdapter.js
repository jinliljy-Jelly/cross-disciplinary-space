// GLBCharacterAdapter：GLB / GLTF 人物模型适配（P3 起承载两位院士的正式模型）。
// 基于 人物交付包 集成套件移植（Meshopt 解码 + Tripo A-pose 修正 + 身高归一化 +
// PoseController 骨骼动作），对外保持与程序化适配器相同的动作接口：
//   idle / nod / wave / speak / point / appear
// 无动画 clip 时以骨骼姿态 + 头颈微动作为降级方案。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CharacterAdapter } from './CharacterAdapter.js';
import { mapRig, applyRestPose, PoseController } from './glbPoseKit.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const ACTION_DUR = { wave: 2.2, nod: 1.5, speak: 2.6, point: 2.4, idle: Infinity };

export class GLBCharacterAdapter extends CharacterAdapter {
  constructor(config) {
    super(config);
    this.mixer = null;
    this.clips = new Map();
    this.currentClip = null;
    this.pose = null; // PoseController
    this.neckBone = null;
    this.headBone = null;
    this.materials = [];
    this.appear = null; // 接入淡入 { t, dur }
    this.speakT = -1; // 发言微动相位（<0 表示不在发言）
    this.speakDur = 0;
    this.headYaw = 0;
    this.headYawTarget = 0;
    this.headPitch = 0;
    this.headPitchTarget = 0;
    this.actionName = config.initialAction ?? 'idle';
    this.actionT = 0;
    this.actionData = {};
    this.nodT = -1; // 点头相位计时（<0 表示未在进行）
    this.armRaise = 0; // 0..1 外展插值
    this.armRaiseTarget = 0;
    this.waveT = -1; // 挥手摆动相位
  }

  async load() {
    if (!this.config.modelPath) {
      throw new Error(`[GLBCharacterAdapter] ${this.config.id} 缺少 modelPath`);
    }
    const loader = new GLTFLoader();
    // Draco / Meshopt 解码器（本地 three 目录，不访问外网）
    const draco = new DRACOLoader();
    draco.setDecoderPath('./vendor/three/addons/libs/draco/gltf/');
    loader.setDRACOLoader(draco);
    loader.setMeshoptDecoder(MeshoptDecoder);

    const gltf = await loader.loadAsync(this.config.modelPath);
    const model = gltf.scene;

    // Tripo A-pose 修正（profile.rotationY / restPose）
    const profile = this.config.profile;
    if (profile) {
      model.rotation.y += THREE.MathUtils.degToRad(profile.rotationY ?? 0);
      applyRestPose(model, profile);
    }
    model.updateMatrixWorld(true);

    // 身高归一化：脚踩 y=0、目标身高、水平居中
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    if (box.isEmpty() || !Number.isFinite(size.y) || size.y <= 0) {
      throw new Error('[GLBCharacterAdapter] 模型没有有效的可见几何体');
    }
    const targetHeight = this.config.targetHeight ?? 1.45;
    const wrapper = new THREE.Group();
    wrapper.add(model);
    wrapper.scale.setScalar(targetHeight / size.y);
    wrapper.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromObject(wrapper);
    const center = fitted.getCenter(new THREE.Vector3());
    wrapper.position.set(-center.x, -fitted.min.y, -center.z);
    wrapper.updateMatrixWorld(true);
    this.root.add(wrapper);

    wrapper.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (!this.materials.includes(m)) this.materials.push(m);
      }
    });

    // 骨骼姿态控制器 + 头颈骨骼（视线 / 发言微动 / 程序化降级）
    this.pose = new PoseController(wrapper, mapRig(wrapper));
    this.headBone = this.pose.joint('head') ?? this.pose.joint('neck');
    this.neckBone = this.pose.joint('neck');

    // 手臂瞄准法所需：右肩与右手骨骼 + rest 时的手臂长度
    const upperArm = this.pose.joint('rightUpperArm');
    let handBone = null;
    wrapper.traverse((o) => {
      if (!o.isBone) return;
      if (/hand/i.test(o.name) && /right/i.test(o.name)) {
        if (!handBone || o.name.length < handBone.name.length) handBone = o;
      }
    });
    this.upperArmBone = upperArm;
    this.handBone = handBone;
    if (upperArm && handBone) {
      this.root.updateMatrixWorld(true);
      const s = new THREE.Vector3();
      const h = new THREE.Vector3();
      upperArm.getWorldPosition(s);
      handBone.getWorldPosition(h);
      this.armLength = s.distanceTo(h);
      this.shoulderLocal = this.root.worldToLocal(s.clone());
      const hLocal = this.root.worldToLocal(h.clone());
      this.restArmDirLocal = hLocal.clone().sub(this.shoulderLocal).normalize();
    }

    // 接入淡入初始态
    this.applyAppearOpacity(0);
    return true;
  }

  applyAppearOpacity(p) {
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

  playAppear(duration = 1.2) {
    this.appear = { t: 0, dur: Math.max(0.05, duration) };
    this.applyAppearOpacity(0);
    return true;
  }

  /** GLB 骨骼无对话动画 clip，nod / wave / point 全部走 PoseController 骨骼姿态 */
  playAction(name, opts = {}) {
    this.actionName = name;
    this.actionT = 0;
    this.actionData = { ...opts };
    const dur = opts.duration ?? ACTION_DUR[name] ?? 2;
    this.actionDur = dur;

    switch (name) {
      case 'nod':
        // 启动完整点头循环（下压→停留→回正，0.6s），只旋转头部
        this.nodT = 0;
        break;
      case 'wave':
      case 'point':
        // 院士保持手臂自然下垂（不使用举手动画）
        this.armRaiseTarget = 0;
        this.waveT = -1;
        break;
      case 'speak':
        // 发言仅做头颈附加微动；边说边指时同步外展右臂
        this.speakT = 0;
        this.speakDur = dur;
        this.armRaiseTarget = 0; // 院士保持手臂自然下垂
        break;
      case 'idle':
        this.nodT = -1;
        this.armRaiseTarget = 0;
        this.waveT = -1;
        this.speakT = -1;
        break;
      default:
        break;
    }
    return true;
  }

  setHeadYawTarget(yaw) {
    this.headYawTarget = yaw;
  }

  setHeadPitchTarget(pitch) {
    this.headPitchTarget = pitch;
  }

  update(dt) {
    this.actionT += dt;
    if (this.mixer) this.mixer.update(dt);
    this.pose?.update(dt);

    // ── 视线阻尼 ─────────────────────────────────────────────
    this.headYaw += (this.headYawTarget - this.headYaw) * (1 - Math.exp(-4.5 * dt));
    this.headPitch += (this.headPitchTarget - this.headPitch) * (1 - Math.exp(-4.5 * dt));

    // ── 发言微动相位 ─────────────────────────────────────────
    let speakSway = 0;
    if (this.speakT >= 0) {
      this.speakT += dt;
      const e = clamp(Math.min(this.speakT / 0.4, (this.actionDur - this.speakT) / 0.4), 0, 1);
      speakSway = Math.sin(this.speakT * 3.2) * 0.09 * e;
      if (this.speakT >= this.actionDur) this.speakT = -1;
    }

    // ── 点头：显式三阶段（下压 → 停留 → 回正），只作用于头部 ──
    // 角度每帧由 rest 重新计算，天然无累积；结束严格归零。
    // 时间轴：0–0.2s 下压 / 0.2–0.28s 停留 / 0.28–0.6s 回正
    let nodAngle = 0; // 弧度，正值 = 低头
    if (this.nodT >= 0) {
      this.nodT += dt;
      const A = THREE.MathUtils.degToRad(10); // 低头 10°
      const t = this.nodT;
      if (t < 0.2) {
        nodAngle = A * easeInOut(t / 0.2);
      } else if (t < 0.28) {
        nodAngle = A;
      } else if (t < 0.6) {
        nodAngle = A * (1 - easeInOut((t - 0.28) / 0.32));
      } else {
        nodAngle = 0;
        this.nodT = -1;
      }
    }

    // ── 右臂外展（世界系，绕角色前向轴）────────────────────
    // 抬手离身、不穿头；挥手时叠加摆动
    this.armRaise += (this.armRaiseTarget - this.armRaise) * (1 - Math.exp(-6 * dt));
    let waveOsc = 0;
    if (this.waveT >= 0) {
      this.waveT += dt;
      const e = clamp(Math.min(this.waveT / 0.3, (this.actionDur - this.waveT) / 0.3), 0, 1);
      // 挥手：在抬臂角度上叠加明显摆动，手随之前后扫动
      waveOsc = Math.sin(this.waveT * 8.5) * 24 * e;
      if (this.waveT >= this.actionDur) this.waveT = -1;
    }
    // ── 右臂：目标瞄准法（与骨骼局部轴无关）──────────────────
    // 把整条手臂旋向「手举在头侧」的目标方向；挥手 = 目标左右摆动
    const upper = this.upperArmBone;
    if (upper) {
      const restLocal = this.pose.originals.get(upper);
      if (this.armRaise > 0.002 && this.armLength && this.shoulderLocal) {
        const rootQ = this.root.quaternion;
        // 角色局部系：手臂在「侧-上」平面内举起，挥手时在 32°–68° 间扫动，
        // 并略向前，保证手与头之间有清晰空隙（Q 版短臂无法高过头顶）
        const elev = THREE.MathUtils.degToRad(18 + waveOsc * 0.55);
        const out = new THREE.Vector3(1, 0, 0).multiplyScalar(Math.cos(elev));
        const upv = new THREE.Vector3(0, 1, 0).multiplyScalar(Math.sin(elev));
        const fwdv = new THREE.Vector3(0, 0, 1).multiplyScalar(0.22);
        const dirLocal = out.add(upv).add(fwdv).normalize();
        // rest 时手臂方向（角色局部 → 世界）
        const parentQ = new THREE.Quaternion();
        upper.parent.getWorldQuaternion(parentQ);
        const restWorld = parentQ.clone().multiply(restLocal);
        const restDirWorld = this.restArmDirLocal.clone().applyQuaternion(rootQ).normalize();
        const targetDirWorld = dirLocal.clone().applyQuaternion(rootQ).normalize();
        const target = restDirWorld.clone().lerp(targetDirWorld, this.armRaise).normalize();
        const delta = new THREE.Quaternion().setFromUnitVectors(restDirWorld, target);
        upper.quaternion.copy(parentQ.clone().invert().multiply(delta.multiply(restWorld)));
      } else {
        upper.quaternion.copy(restLocal);
      }
    }

    // ── 头部骨骼：世界系 rest + 世界Y偏航 + 角色右轴俯仰 ──────
    // 不依赖 mixamorig 局部轴约定，任意骨架导出均产生正确点头/转头
    const bone = this.headBone;
    if (bone) {
      const parentQ = new THREE.Quaternion();
      if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
      const restLocal = this.pose?.originals.get(bone) ?? new THREE.Quaternion();
      const restWorld = parentQ.clone().multiply(restLocal);

      const yawQ = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        this.headYaw + speakSway,
      );
      // 角色「右向轴」由 profile.rotationY 推出的朝向决定（模型在 root 内有朝向修正），
      // 直接取 root 局部 X 是朝向轴，绕它旋转会变成歪头
      const yawFix = THREE.MathUtils.degToRad(this.config.profile?.rotationY ?? 0);
      const facingRoot = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yawFix);
      const rightRoot = new THREE.Vector3().crossVectors(facingRoot, new THREE.Vector3(0, 1, 0)).normalize();
      const rightAxis = rightRoot.applyQuaternion(this.root.quaternion);
      // headPitch 语义：正值=抬头看高处；nodAngle 正值=低头
      const pitchQ = new THREE.Quaternion().setFromAxisAngle(rightAxis, -this.headPitch + nodAngle);

      const worldTarget = yawQ.multiply(restWorld).multiply(pitchQ);
      const parentInv = parentQ.clone().invert();
      bone.quaternion.copy(parentInv).multiply(worldTarget);
    }

    // ── 接入淡入 ─────────────────────────────────────────────
    if (this.appear) {
      this.appear.t += dt;
      const p = Math.min(this.appear.t / this.appear.dur, 1);
      this.applyAppearOpacity(easeInOut(p));
      const s = (this.config.scale ?? 1) * (0.92 + 0.08 * p);
      this.root.scale.setScalar(s);
      if (p >= 1) {
        this.appear = null;
        this.playAction('idle');
      }
    }

    // 动作结束 → 回到待机（手臂同步放下）
    if (this.actionName !== 'idle' && this.actionName !== 'speak' && this.actionT >= this.actionDur) {
      this.actionName = 'idle';
      this.armRaiseTarget = 0;
    }
    if (this.actionName === 'speak' && this.speakT < 0) {
      this.actionName = 'idle';
      this.armRaiseTarget = 0;
    }
  }
}
