// 对话气泡层（P2/P3）：HTML 覆盖层，锚定在角色头部三维投影位置。
// 气泡寿命用 tick 的 dt 倒计时（兼容 P3 逐帧确定性录制），不依赖墙钟。
// 只依赖 CharacterManager 的统一接口，不接触人物 Mesh。
import * as THREE from 'three';

const HEAD_ANCHOR = new THREE.Vector3();

export function createBubbleLayer({ container = document.body, camera, characters, onBubbleShow, onBubbleEnd, largeText = false, viewOffsetX = 0, viewWidth = null } = {}) {
  const root = document.createElement('div');
  root.id = 'bubble-layer';
  container.appendChild(root);

  /** id → { el, remaining } */
  const active = new Map();

  function show(id, text, duration = 4) {
    const ctrl = characters.getCharacter(id);
    if (!ctrl || !text) return;
    // 同一角色新气泡替换旧气泡
    active.get(id)?.el.remove();

    // P3 修订：气泡只含正文；说话人姓名由脚下身份标签发光标识
    const el = document.createElement('div');
    el.className = largeText ? 'bubble bubble-lg' : 'bubble';
    const textEl = document.createElement('div');
    textEl.className = 'bubble-text';
    textEl.textContent = text;
    el.appendChild(textEl);
    root.appendChild(el);

    active.set(id, { el, remaining: duration });
    onBubbleShow?.(id);
  }

  function remove(id) {
    const b = active.get(id);
    if (!b) return;
    b.el.remove();
    active.delete(id);
    onBubbleEnd?.(id);
  }

  function update(dt = 0) {
    const vw = viewWidth ?? window.innerWidth;
    for (const [id, b] of [...active.entries()]) {
      b.remaining -= dt;
      if (b.remaining <= 0) {
        remove(id);
        continue;
      }
      const ctrl = characters.getCharacter(id);
      if (!ctrl || !ctrl.root.visible) {
        b.el.style.opacity = '0';
        continue;
      }
      ctrl.getHeadWorldPosition(HEAD_ANCHOR);
      HEAD_ANCHOR.project(camera);
      if (HEAD_ANCHOR.z > 1) {
        b.el.style.opacity = '0';
        continue;
      }
      const x = viewOffsetX + (HEAD_ANCHOR.x * 0.5 + 0.5) * vw;
      const y = (-HEAD_ANCHOR.y * 0.5 + 0.5) * window.innerHeight;
      b.el.style.opacity = '1';
      b.el.style.transform = `translate(${x.toFixed(1)}px, ${(y - 14).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  function clear() {
    for (const [id] of [...active.keys()]) remove(id);
  }

  return { show, update, clear };
}
