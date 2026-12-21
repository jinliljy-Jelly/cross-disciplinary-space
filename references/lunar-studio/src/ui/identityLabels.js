// 身份标签层（P3）：头顶持续显示「姓名 + 专业身份」两行标签。
// HTML 覆盖层，逐帧跟随角色头部投影，始终面向摄像机（DOM 天然面向屏幕）。
// 与气泡共用解耦约定：只通过 CharacterManager 接口取位置，不碰人物 Mesh。
import * as THREE from 'three';

const ANCHOR = new THREE.Vector3();

const LABEL_DEFS = {
  student_01: { name: '学生 A', role: '项目成员' },
  student_02: { name: '学生 B', role: '项目成员' },
  academician_01: { name: '聂院士', role: '土木工程院士' },
  academician_02: { name: '庄院士', role: '建筑学院士' },
};

export function createIdentityLabels({ container = document.body, camera, characters, viewOffsetX = 0, viewWidth = null }) {
  const root = document.createElement('div');
  root.id = 'id-label-layer';
  container.appendChild(root);

  const labels = new Map();
  for (const [id, def] of Object.entries(LABEL_DEFS)) {
    if (!characters.getCharacter(id)) continue;
    const el = document.createElement('div');
    el.className = 'id-label';
    el.innerHTML = `
      <span class="id-label-name"></span>
      <span class="id-label-role"></span>`;
    el.querySelector('.id-label-name').textContent = def.name;
    el.querySelector('.id-label-role').textContent = def.role;
    el.style.opacity = '0'; // 等待时间轴依次淡入
    root.appendChild(el);
    labels.set(id, { el, shown: false });
  }

  function show(id) {
    const l = labels.get(id);
    if (l) {
      l.shown = true;
      l.el.classList.add('is-shown'); // CSS 过渡淡入
    }
  }

  function showAll() {
    for (const [id] of labels) show(id);
  }

  function hideAll() {
    for (const [, l] of labels) {
      l.shown = false;
      l.el.classList.remove('is-shown');
    }
  }

  /** 该角色发言时由气泡层调用：脚下标签高亮发光，标识说话人 */
  function setSpeechHighlight(id, active) {
    const l = labels.get(id);
    if (l) l.speaking = active;
  }

  function update() {
    const vw = viewWidth ?? window.innerWidth;
    for (const [id, l] of labels) {
      const ctrl = characters.getCharacter(id);
      if (!ctrl || !ctrl.root.visible) {
        l.el.style.opacity = '0';
        continue;
      }
      // 锚点在人物脚下前缘：标签悬挂在人物下方，避免被头顶气泡遮挡
      const p = ctrl.root.position;
      ANCHOR.set(p.x, 0.02, p.z).project(camera);
      if (ANCHOR.z > 1) {
        l.el.style.opacity = '0';
        continue;
      }
      const x = viewOffsetX + (ANCHOR.x * 0.5 + 0.5) * vw;
      const y = (-ANCHOR.y * 0.5 + 0.5) * window.innerHeight;
      // 标签顶边贴锚点 → 向下悬挂在人物脚下
      l.el.style.transform = `translate(${x.toFixed(1)}px, ${(y + 10).toFixed(1)}px) translate(-50%, 0)`;
      l.el.classList.toggle('is-speaking', !!l.speaking);
      l.el.style.opacity = l.shown ? '1' : '0';
    }
  }

  return { show, showAll, hideAll, setSpeechHighlight, update };
}
