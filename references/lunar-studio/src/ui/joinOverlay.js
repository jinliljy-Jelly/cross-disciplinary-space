// 接入反馈层（P3）：桌面机器人接入状态面板 + 「已进入讨论」通知。
// 现实机器人接入是事件来源（source: desktop_robot），数字分身出现是场景执行结果。
// 通知在接入动画完成（duration 倒计时，走 tick dt）后显示，兼容逐帧录制。
const ROW_IDS = ['student_01', 'student_02', 'academician_01', 'academician_02'];

export function createJoinOverlay({ container = document.body, bus, characters }) {
  const root = document.createElement('div');
  root.id = 'join-overlay';
  root.innerHTML = `
    <div class="robots-panel">
      <div class="robots-title">DESKTOP ROBOTS · 桌面机器人</div>
      ${ROW_IDS.map(
        (id) => `
      <div class="robot-row" data-id="${id}">
        <span class="robot-dot"></span>
        <span class="robot-name"></span>
        <span class="robot-status">待机</span>
      </div>`,
      ).join('')}
    </div>
    <div class="join-notify"></div>`;
  container.appendChild(root);

  // 行信息（姓名取自角色配置）
  for (const id of ROW_IDS) {
    const row = root.querySelector(`.robot-row[data-id="${id}"]`);
    const cfg = characters.getCharacter(id)?.config;
    row.querySelector('.robot-name').textContent = cfg?.name ?? id;
  }

  const notifyEl = root.querySelector('.join-notify');
  const pending = []; // { remaining, text }
  let shown = null; // { el, remaining }

  function showNotify(text) {
    notifyEl.textContent = text;
    notifyEl.classList.add('is-shown');
    shown = { remaining: 2.6 };
  }

  function update(dt = 0) {
    // 待显示通知队列（等待对应角色的接入动画完成）
    if (pending.length) {
      pending[0].remaining -= dt;
      if (pending[0].remaining <= 0) {
        const { text } = pending.shift();
        showNotify(text);
      }
    }
    if (shown) {
      shown.remaining -= dt;
      if (shown.remaining <= 0) {
        notifyEl.classList.remove('is-shown');
        shown = null;
      }
    }
  }

  function setRow(id, statusText, cls) {
    const row = root.querySelector(`.robot-row[data-id="${id}"]`);
    if (!row) return;
    row.classList.remove('is-connected', 'is-connecting');
    if (cls) row.classList.add(cls);
    row.querySelector('.robot-status').textContent = statusText;
  }

  function reset() {
    pending.length = 0;
    shown = null;
    notifyEl.classList.remove('is-shown');
    for (const id of ROW_IDS) setRow(id, '待机', null);
  }

  /** 标记某成员「连接中」（现实机器人握手中，数字分身尚未出现） */
  function setConnecting(id) {
    setRow(id, '连接中', 'is-connecting');
  }

  /** 标记某成员「已连接」（跳过接入事件直接点亮，用于开场已在场成员） */
  function setOnline(id) {
    setRow(id, '已连接', 'is-connected');
  }

  // 接入事件：点亮指示灯；通知等待接入动画完成后显示
  bus.on('character.join', ({ characterId, id: aliasId, duration, name } = {}) => {
    const cid = characterId ?? aliasId;
    const ctrl = characters.getCharacter(cid);
    if (!ctrl) return;
    setRow(cid, '已连接', 'is-connected');
    const cfg = ctrl.config;
    const label = name ?? (cfg.role ? `${cfg.name} · ${cfg.role}` : cfg.name);
    pending.push({ remaining: duration ?? 1.2, text: `${label} 已进入讨论` });
  });

  return { update, reset, setConnecting, setOnline };
}
