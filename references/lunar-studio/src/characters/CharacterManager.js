// CharacterManager：所有角色的统一管理入口（P1.5）。
// 场景 / 事件系统 / UI 只与本模块交互，绝不直接操作人物 Mesh。
import { CharacterController } from './CharacterController.js';
import { ProceduralCharacterAdapter } from './adapters/ProceduralCharacterAdapter.js';
import { GLBCharacterAdapter } from './adapters/GLBCharacterAdapter.js';

export class CharacterManager {
  constructor(scene, opts = {}) {
    this.scene = scene;
    // 交互模式下加载完成即显示；录制模式由接入事件逐个显示
    this.defaultVisible = opts.defaultVisible ?? true;
    /** @type {Map<string, CharacterController>} */
    this.characters = new Map();
  }

  /** 按配置创建角色（modelType 决定适配器；加载完成后自动显示并进入初始动作） */
  addCharacter(config) {
    if (this.characters.has(config.id)) {
      console.warn(`[characters] 角色 id 已存在: ${config.id}`);
      return this.characters.get(config.id);
    }
    const adapter =
      config.modelType === 'gltf'
        ? new GLBCharacterAdapter(config)
        : new ProceduralCharacterAdapter(config);
    const ctrl = new CharacterController(config, adapter, {
      getPosition: (id) => this.characters.get(id)?.root.position.clone() ?? null,
    });
    this.characters.set(config.id, ctrl);
    this.scene.add(ctrl.root);
    ctrl.root.visible = false; // 加载完成后显示

    Promise.resolve(adapter.load())
      .then(() => {
        ctrl.root.visible = this.defaultVisible;
        if (ctrl.root.visible) ctrl.playAction(config.initialAction ?? 'idle');
      })
      .catch((err) => {
        console.error(`[characters] 角色 ${config.id} 模型加载失败:`, err);
        this.removeCharacter(config.id);
      });
    return ctrl;
  }

  removeCharacter(id) {
    const ctrl = this.characters.get(id);
    if (!ctrl) return false;
    this.scene.remove(ctrl.root);
    ctrl.adapter.dispose();
    this.characters.delete(id);
    return true;
  }

  getCharacter(id) {
    return this.characters.get(id) ?? null;
  }

  /** 兼容别名（P1 工具链使用） */
  get(id) {
    return this.getCharacter(id);
  }

  setPosition(id, position) {
    this.getCharacter(id)?.setPosition(position);
  }

  setRotation(id, yaw) {
    this.getCharacter(id)?.setRotation(yaw);
  }

  setVisible(id, visible) {
    this.getCharacter(id)?.setVisible(visible);
  }

  playAction(id, action, opts = {}) {
    return this.getCharacter(id)?.playAction(action, opts) ?? false;
  }

  moveTo(id, position, duration = null) {
    this.getCharacter(id)?.moveTo(position.x, position.z, duration);
  }

  /** P1 兼容别名 */
  walkTo(id, x, z, duration = null) {
    this.moveTo(id, { x, z }, duration);
  }

  lookAt(id, targetId) {
    const ctrl = this.getCharacter(id);
    if (!ctrl) return;
    if (targetId === '__dome__') {
      // 特殊注视点：穹顶中心偏上（结构 / 采光讨论）
      ctrl.lookAt('__dome__');
      return;
    }
    if (targetId && !this.characters.has(targetId)) {
      console.warn(`[characters] lookAt 未知目标: ${targetId}`);
      return;
    }
    ctrl.lookAt(targetId ?? null);
  }

  /** 接入（P3 语义：桌面机器人接入 → 分身淡入出现；由事件入口调用） */
  join(id, position = null, duration = 1.2) {
    const ctrl = this.getCharacter(id);
    if (!ctrl) return;
    if (position) ctrl.setPosition(position);
    ctrl.setVisible(true);
    ctrl.lookAt(null);
    ctrl.startAppear(duration);
  }

  update(dt, elapsed) {
    for (const ctrl of this.characters.values()) ctrl.update(dt, elapsed);
  }
}
