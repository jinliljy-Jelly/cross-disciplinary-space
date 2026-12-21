// 想法流面板（P3 双屏版）：固定 4 条讨论主题槽位，按时间轴依次点亮。
// 位于左侧屏幕（穹顶侧向视角画面边缘），不遮挡玻璃主体。
// 已点亮的关键词保持稳定（不闪烁）；达成共识时卡片高亮 + 状态灯变色。
// 28s 时间轴的旧关键词若不在槽位中，则追加到列表尾部（兼容行为）。
const TOPICS = ['外部景观组织', '分区智能调光', '结构轻量化', '自然采光与眩光控制'];

export function createIdeaFlow({ container = document.body, bus, limit = 6 } = {}) {
  const root = document.createElement('div');
  root.id = 'idea-flow';
  root.innerHTML = `
    <div class="idea-head">
      <span class="idea-title">IDEA FLOW · 想法流</span>
      <span class="idea-dot"></span>
    </div>
    <div class="idea-list"></div>
    <div class="idea-consensus is-hidden">
      <div class="idea-consensus-tag">讨论共识</div>
      <div class="idea-consensus-title">分区智能调光玻璃</div>
      <ul class="idea-consensus-points">
        <li>改善采光舒适度</li>
        <li>保留外部景观视野</li>
        <li>兼顾结构适配与轻量化</li>
      </ul>
    </div>`;
  container.appendChild(root);

  const list = root.querySelector('.idea-list');
  const consensus = root.querySelector('.idea-consensus');
  const dot = root.querySelector('.idea-dot');

  // 初始渲染固定主题槽位（待定态，随时间轴点亮）
  function buildSlots() {
    list.innerHTML = '';
    TOPICS.forEach((topic) => {
      const chip = document.createElement('div');
      chip.className = 'idea-chip is-pending';
      chip.innerHTML = `<span class="idea-index"></span><span class="idea-text"></span>`;
      chip.querySelector('.idea-text').textContent = topic;
      list.appendChild(chip);
    });
    renumber();
  }

  function renumber() {
    [...list.children].forEach((el, i) => {
      el.querySelector('.idea-index').textContent = String(i + 1).padStart(2, '0');
    });
  }

  function add(keyword) {
    if (!keyword) return;
    // 命中固定槽位 → 点亮（重复点亮无副作用，保持稳定不闪烁）
    const hit = [...list.children].find((el) => {
      const t = el.querySelector('.idea-text').textContent;
      return t === keyword || t.includes(keyword) || keyword.includes(t);
    });
    if (hit) {
      hit.classList.add('is-lit');
      return;
    }
    // 未命中（28s 旧关键词）→ 追加
    const chip = document.createElement('div');
    chip.className = 'idea-chip is-lit';
    chip.innerHTML = `<span class="idea-index"></span><span class="idea-text"></span>`;
    chip.querySelector('.idea-text').textContent = keyword;
    list.appendChild(chip);
    while (list.children.length > limit) list.firstElementChild.remove();
    renumber();
  }

  function showConsensus() {
    consensus.classList.remove('is-hidden');
    consensus.classList.add('is-shown');
    // 共识达成状态变化：状态灯 绿 → 琥珀
    dot.classList.add('is-consensus');
  }

  function reset() {
    buildSlots();
    consensus.classList.add('is-hidden');
    consensus.classList.remove('is-shown');
    dot.classList.remove('is-consensus');
  }

  buildSlots();
  bus.on('discussion.keyword_added', ({ keyword } = {}) => add(keyword));

  return { add, showConsensus, reset };
}
