// 人物模块入口（P1.5）：保持 P1 的 createCharacters(scene) 调用签名不变。
// 架构：
//   CharacterManager            统一管理（add/remove/get/setPosition/…）
//   └─ CharacterController      位置 / 旋转 / 状态 / 移动 / 视线
//      └─ CharacterAdapter      统一模型接口
//         ├─ ProceduralCharacterAdapter   当前程序化模型
//         └─ GLBCharacterAdapter          GLB 模型（AnimationMixer + 程序化降级）
import { CharacterManager } from './CharacterManager.js';
import { CHARACTER_CONFIGS } from './config.js';

export { CharacterManager } from './CharacterManager.js';
export { CharacterController } from './CharacterController.js';
export { CHARACTER_CONFIGS, ASSETS_DIR, FLOOR_Y } from './config.js';
export { CharacterAdapter } from './adapters/CharacterAdapter.js';
export { ProceduralCharacterAdapter } from './adapters/ProceduralCharacterAdapter.js';
export { GLBCharacterAdapter } from './adapters/GLBCharacterAdapter.js';

/** 创建管理器并按默认配置加入全部角色（P1 调用签名兼容） */
export function createCharacters(scene, env, opts = {}) {
  const manager = new CharacterManager(scene, opts);
  for (const config of CHARACTER_CONFIGS) {
    manager.addCharacter(config);
  }
  return manager;
}
