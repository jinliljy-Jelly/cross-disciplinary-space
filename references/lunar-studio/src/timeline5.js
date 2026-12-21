// 5 秒快剪时间轴（P3 同步版 v3）——与现实机器人接入视频对齐：
// 0–1s   前三位成员已在场待机；机器人面板：前三位「已连接」，末位院士「连接中」
// 1–2s   末位院士接入事件触发（source: desktop_robot），0.5s 快速淡入 + 姓名/身份标签
// 2–3s   接入完成，转向讨论中心，其他三人轻微回应，四人进入共同讨论状态
// 3–5s   维持四人讨论（轻量气泡对话 + 想法流关键词 + 智能玻璃调光）
// 末位接入者由 characters/config.js 的 LAST_JOINING_SCHOLAR_ID 配置，时间轴零硬编码。
// 镜头全程保持主机位，不做拉远。
import { LAST_JOINING_SCHOLAR_ID } from './characters/config.js';

const DURATION = 5;
const ALL_IDS = ['student_01', 'student_02', 'academician_01', 'academician_02'];
// 开场已在场的三位（末位接入者除外）
const PRESENT_IDS = ALL_IDS.filter((id) => id !== LAST_JOINING_SCHOLAR_ID);
// 对白按专业身份固定，与接入顺序解耦：
// 调光方案（建筑话题）→ 庄院士（建筑学院士）；结构回应（土木话题）→ 聂院士（土木工程院士）
const SCHOLAR_ARCH = 'academician_02'; // 庄院士 · 建筑学院士
const SCHOLAR_CIVIL = 'academician_01'; // 聂院士 · 土木工程院士
const STUDENT_A = 'student_01';

export function createFastTimeline({
  bus,
  characters,
  bubbles,
  labels,
  ideaFlow,
  joinOverlay,
  architecture,
  camera,
  controls,
  container = document.body,
}) {
  // 录制态从第 0 帧生效
  document.body.classList.add('recording');

  const endCard = document.createElement('div');
  endCard.className = 'end-card end-card-compact';
  endCard.textContent = '让思想被记录，让建筑回应讨论。';
  container.appendChild(endCard);

  const join = (characterId, duration = 0.4) =>
    bus.dispatchSceneEvent({
      type: 'character.join',
      source: 'desktop_robot',
      payload: { characterId, duration },
    });
  const speak = (id, text, duration, target, opts = {}) =>
    bus.dispatchSceneEvent({
      type: 'character.speak',
      source: id,
      payload: { id, text, duration, target, ...opts },
    });
  const keyword = (kw) =>
    bus.dispatchSceneEvent({ type: 'discussion.keyword_added', source: 'timeline', payload: { keyword: kw } });

  const HOME_POS = [0, 1.62, 6.15];
  const HOME_TGT = [0, 0.95, -0.7];

  const cues = [
    { t: 0.02, label: 'recording', fn: () => {} },
    // ── 0–1s：前三位已在场（无接入动画），末位院士「连接中」──
    {
      t: 0.05,
      label: '开场在场状态',
      fn: () => {
        for (const id of PRESENT_IDS) {
          characters.setVisible(id, true);
          characters.playAction(id, 'idle');
          labels.show(id);
          joinOverlay.setOnline(id);
        }
        joinOverlay.setConnecting(LAST_JOINING_SCHOLAR_ID);
      },
    },
    // ── 1–2s：末位院士接入事件（现实机器人触发）────────────
    { t: 1.0, label: '末位院士接入', fn: () => join(LAST_JOINING_SCHOLAR_ID, 0.5) },
    // 淡入完成后显示姓名 + 专业身份标签
    { t: 1.55, label: '末位标签', fn: () => labels.show(LAST_JOINING_SCHOLAR_ID) },
    // ── 2–3s：接入完成 → 转向讨论中心 → 其他三人轻微回应 ──
    {
      t: 2.0,
      label: '末位转向讨论中心 + 他人回应',
      fn: () => {
        characters.lookAt(LAST_JOINING_SCHOLAR_ID, '__dome__');
        for (const id of PRESENT_IDS) characters.lookAt(id, LAST_JOINING_SCHOLAR_ID);
      },
    },
    {
      t: 2.8,
      label: '回应收敛',
      fn: () => {
        // 短暂回应后回到各自自然朝向，进入讨论状态
        for (const id of ALL_IDS) characters.lookAt(id, null);
      },
    },
    // ── 3–5s：四人共同讨论状态（轻量对话 + 想法流按 01–04 依次点亮 + 调光）──
    {
      t: 3.0,
      label: '学生 A 提问',
      fn: () => {
        characters.lookAt(STUDENT_A, LAST_JOINING_SCHOLAR_ID);
        characters.playAction(STUDENT_A, 'speak', { duration: 0.6, target: LAST_JOINING_SCHOLAR_ID });
        speak(STUDENT_A, '穹顶采光过强？', 0.6, LAST_JOINING_SCHOLAR_ID);
        keyword('外部景观组织'); // 想法流 01
      },
    },
    {
      t: 3.7,
      label: '庄院士提出调光方案',
      fn: () => {
        characters.lookAt(SCHOLAR_ARCH, STUDENT_A);
        characters.playAction(SCHOLAR_ARCH, 'speak', { duration: 0.65, target: STUDENT_A });
        speak(SCHOLAR_ARCH, '建议分区智能调光玻璃', 0.65, STUDENT_A);
        keyword('分区智能调光'); // 想法流 02
      },
    },
    {
      t: 3.8,
      label: '触发智能玻璃调光',
      fn: () =>
        bus.dispatchSceneEvent({
          type: 'architecture.update',
          source: SCHOLAR_ARCH,
          payload: { component: 'smart_glass', property: 'tint', value: 'amber', duration: 1.5 },
        }),
    },
    {
      t: 4.45,
      label: '聂院士回应',
      fn: () => {
        characters.lookAt(SCHOLAR_CIVIL, SCHOLAR_ARCH);
        characters.playAction(SCHOLAR_CIVIL, 'speak', { duration: 0.5, target: SCHOLAR_ARCH });
        speak(SCHOLAR_CIVIL, '结构分格适配骨架', 0.5, SCHOLAR_ARCH);
        keyword('结构轻量化'); // 想法流 03
      },
    },
    { t: 4.62, label: '想法流 04', fn: () => keyword('自然采光与眩光控制') },
    {
      t: 4.75,
      label: '共识卡片',
      fn: () => ideaFlow.showConsensus(),
    },
    {
      t: 4.85,
      label: '自然平视',
      fn: () => {
        // 结尾不做集体仰头：清除注视目标，回到自然平视前方
        for (const ctrl of characters.characters.values()) ctrl.lookAt(null);
      },
    },
  ];

  let elapsed = -1;
  let playing = false;
  const fired = new Set();

  function applyHomeCamera() {
    camera.position.set(...HOME_POS);
    controls.target.set(...HOME_TGT);
    if (camera.fov !== 52) {
      camera.fov = 52;
      camera.updateProjectionMatrix();
    }
  }

  function reset() {
    elapsed = -1;
    playing = false;
    fired.clear();
    endCard.classList.remove('is-shown');
    labels.hideAll();
    bubbles.clear();
    ideaFlow.reset();
    joinOverlay.reset();
    architecture.setGlassMode('normal', 0.05);
    for (const ctrl of characters.characters.values()) {
      ctrl.setPosition(ctrl.config.initialPosition);
      ctrl.setRotation(ctrl.config.initialRotation ?? 0);
      ctrl.lookAt(null);
      ctrl.setVisible(false);
      ctrl.playAction('idle');
    }
    applyHomeCamera();
  }

  function play() {
    if (playing) return;
    if (elapsed < 0) reset();
    elapsed = Math.max(elapsed, 0);
    playing = true;
  }

  function pause() {
    playing = false;
  }

  function replay() {
    reset();
    play();
  }

  function update(dt) {
    if (!playing) return;
    elapsed += dt;

    for (const c of cues) {
      if (elapsed >= c.t && !fired.has(c)) {
        fired.add(c);
        c.fn();
      }
    }

    if (elapsed >= DURATION) playing = false;
  }

  return {
    play,
    pause,
    replay,
    reset,
    update,
    joinOverlay,
    get playing() {
      return playing;
    },
    get elapsed() {
      return elapsed;
    },
    duration: DURATION,
    preset: 'fast',
  };
}
