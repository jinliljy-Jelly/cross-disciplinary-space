// CharacterAdapter 基类：统一不同人物模型的控制接口（P1.5）。
//
// 子类契约：
//   load()               构建 / 加载模型到 this.root；返回值（可 async）完成后 Manager 显示角色
//   playAction(name, opts) 执行动作；返回 true=已处理，false=未处理（触发程序化降级）
//   setLocomotion(s)     行走状态 { active, phase } —— 步态 / 位移动画
//   setHeadYawTarget(y)  视线偏航目标（相对躯干朝向，弧度，已按颈部范围裁剪）
//   update(dt, elapsed)  每帧姿态 / 动画推进
//   dispose()            释放资源
//
// 降级协议：GLB 适配器缺少某个动作 clip 时，可对可识别的节点（如头部）做
// 程序化近似；完全无法处理时返回 false，由 Controller 记录并回退 idle。
import * as THREE from 'three';

export class CharacterAdapter {
  constructor(config) {
    this.config = config;
    this.root = new THREE.Group();
    this.root.name = `char_${config.id}`;
  }

  /** 构建 / 加载模型（可在子类覆盖为异步） */
  async load() {
    return true;
  }

  /** @returns {boolean} 是否处理了该动作 */
  playAction(name, opts = {}) {
    return false;
  }

  /** 接入出现动画（淡入 + 轻微缩放）；返回 false 时由 Controller 直接显示 */
  playAppear(duration = 1.2) {
    return false;
  }

  setLocomotion({ active = false, phase = 0 } = {}) {}

  setHeadYawTarget(yaw) {}

  setHeadPitchTarget(pitch) {}

  update(dt, elapsed) {}

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material?.dispose?.();
    });
  }
}
