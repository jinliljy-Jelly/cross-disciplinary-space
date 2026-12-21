// UI 层：只负责 DOM 与用户输入，不直接操作 Three.js 场景。
// 所有交互都转换成 dispatchSceneEvent() 调用。
const DEMO_KEYWORDS = ['外部景观', '光照控制', '遮阳构件', '灵活空间'];
const DEMO_LINES = [
  '我们可以先讨论穹顶采光和遮阳的关系。',
  '把玻璃调成琥珀色，室内会更暖一些。',
  '讨论区还可以再往外壳的方向扩大一点。',
];

export function createUI({ bus, onReset }) {
  const root = document.getElementById('ui');
  const glassBtn = document.getElementById('btn-glass');
  const bubbleBtn = document.getElementById('btn-bubble');
  const keywordBtn = document.getElementById('btn-keyword');
  const resetBtn = document.getElementById('btn-reset');

  let shaded = false;
  let lineIdx = 0;
  let kwIdx = 0;

  glassBtn.addEventListener('click', () => {
    shaded = !shaded;
    bus.dispatchSceneEvent({
      type: 'architecture.update',
      source: 'ui',
      payload: {
        component: 'dome_glass',
        mode: shaded ? 'shade' : 'normal',
        duration: 1.5,
      },
    });
    glassBtn.classList.toggle('is-active', shaded);
    glassBtn.querySelector('.btn-label').textContent = shaded ? '恢复透明玻璃' : '穹顶智能调光';
  });

  bubbleBtn.addEventListener('click', () => {
    // 轮流让不同角色发言（事件路径与未来 AgentDock 一致）
    const speakers = ['student_01', 'academician_01', 'academician_02'];
    const id = speakers[lineIdx % speakers.length];
    bus.dispatchSceneEvent({
      type: 'character.speak',
      source: 'ui',
      payload: { id, text: DEMO_LINES[lineIdx % DEMO_LINES.length], duration: 4.5, target: 'student_01' },
    });
    lineIdx += 1;
  });

  keywordBtn.addEventListener('click', () => {
    bus.dispatchSceneEvent({
      type: 'discussion.keyword_added',
      source: 'ui',
      payload: { keyword: DEMO_KEYWORDS[kwIdx % DEMO_KEYWORDS.length], source: 'ui' },
    });
    kwIdx += 1;
  });

  resetBtn.addEventListener('click', () => {
    shaded = false;
    glassBtn.classList.remove('is-active');
    glassBtn.querySelector('.btn-label').textContent = '穹顶智能调光';
    onReset();
  });

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'h') document.body.classList.toggle('hide-ui');
    if (k === 'g') glassBtn.click();
    if (k === 'b') bubbleBtn.click();
    if (k === 'k') keywordBtn.click();
    if (k === 'r') resetBtn.click();
  });

  return {
    setBusy() {},
    hide() {
      root.classList.add('is-hidden');
    },
    show() {
      root.classList.remove('is-hidden');
    },
  };
}
