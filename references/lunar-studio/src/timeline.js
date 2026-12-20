// 正式演示时间轴（P3，总长 28s）：
// 正式演示时间轴（P3，总长 28s）：
// 学生提问 → 庄院士（建筑）提方案并触发智能玻璃 → 聂院士（土木）补充 →
// 形成共识 → 建筑响应展示。
// 所有动作 / 气泡 / 调光 / 想法流都经 dispatchSceneEvent 或统一人物接口，
// 本模块只做编排，不直接操作人物 Mesh 或建筑对象。
import * as THREE from 'three';

const DURATION = 28;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// 相机：主机位（学生一侧偏后，三人全部入画）→ 结尾抬升 + FOV 扩展拉远
const HOME = {
  pos: [0, 1.7, 7.2],
  tgt: [0, 0.9, -0.8],
};
const PULLED = {
  pos: [0, 2.0, 7.6],
  tgt: [0, 0.7, -0.6],
};
const BASE_FOV = 52;
const PULL_FOV = 62;

export function createTimeline({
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
  // 录制态从第 0 帧生效（隐藏控制面板与光标）
  document.body.classList.add('recording');

  // 结尾字幕
  const endCard = document.createElement('div');
  endCard.className = 'end-card';
  endCard.textContent = '让思想被记录，让建筑回应讨论。';
  container.appendChild(endCard);

  const speak = (id, text, duration, target, opts = {}) =>
    bus.dispatchSceneEvent({
      type: 'character.speak',
      source: id,
      payload: { id, text, duration, target, ...opts },
    });
  const keyword = (kw) => bus.dispatchSceneEvent({ type: 'discussion.keyword_added', source: 'timeline', payload: { keyword: kw } });

  const cues = [
    {
      t: 0.05,
      label: '进入录制状态',
      fn: () => document.body.classList.add('recording'),
    },
    {
      // ── 0–2s：学生 A 接入 ───────────────────────────────────
      t: 0.2,
      label: '学生A 桌面机器人接入',
      fn: () => {
        bus.dispatchSceneEvent({
          type: 'character.join',
          source: 'desktop_robot',
          payload: { characterId: 'student_01', name: '学生 A', duration: 1.2 },
        });
      },
    },
    { t: 1.5, label: '标签·学生A', fn: () => labels.show('student_01') },
    {
      // ── 2–5s：庄院士接入（建筑学科院士）─────────────────────
      t: 2.2,
      label: '庄院士 桌面机器人接入',
      fn: () => {
        bus.dispatchSceneEvent({
          type: 'character.join',
          source: 'desktop_robot',
          payload: { characterId: 'academician_02', name: '庄院士', duration: 1.4 },
        });
      },
    },
    { t: 3.6, label: '庄院士 轻微转头', fn: () => characters.lookAt('academician_02', 'student_01') },
    { t: 3.8, label: '标签·庄院士', fn: () => labels.show('academician_02') },
    {
      // ── 5–8s：聂院士接入（土木工程院士）─────────────────────
      t: 5.2,
      label: '聂院士 桌面机器人接入',
      fn: () => {
        bus.dispatchSceneEvent({
          type: 'character.join',
          source: 'desktop_robot',
          payload: { characterId: 'academician_01', name: '聂院士', duration: 1.4 },
        });
      },
    },
    { t: 6.6, label: '聂院士 轻微入场动作', fn: () => characters.playAction('academician_01', 'nod', { duration: 1.2 }) },
    { t: 6.8, label: '标签·聂院士', fn: () => labels.show('academician_01') },
    {
      t: 7.2,
      label: '进入讨论状态',
      fn: () => {
        characters.lookAt('student_01', 'academician_02');
        characters.lookAt('academician_01', 'student_01');
        characters.lookAt('academician_02', 'student_01');
      },
    },
    {
      // ── 8–12s：学生提出建筑问题 ─────────────────────────────
      t: 8.2,
      label: '学生提问 + 想法流记录',
      fn: () => {
        characters.lookAt('student_01', '__dome__');
        speak(
          'student_01',
          '穹顶采光很好，但有些区域阳光太强，会不会影响讨论时的舒适度？',
          3.7,
          'academician_01',
          { pointArm: true, pitch: -1.5 },
        );
        keyword('自然采光与眩光控制');
      },
    },
    { t: 11.4, label: '两位院士转向学生', fn: () => {
      characters.lookAt('academician_01', 'student_01');
      characters.lookAt('academician_02', 'student_01');
    } },
    {
      // ── 12–17s：庄院士提出智能玻璃方案，玻璃开始调光 ────────
      t: 12.2,
      label: '庄院士发言',
      fn: () => {
        characters.lookAt('academician_02', '__dome__');
        characters.playAction('academician_02', 'speak', { duration: 4.6, target: 'student_01' });
        speak(
          'academician_02',
          '可以考虑分区智能调光玻璃。强光区域适当降低透光率，同时保留主要观景面的通透性。',
          4.6,
          'student_01',
        );
      },
    },
    {
      t: 14.2,
      label: '触发智能玻璃调光 + 想法流',
      fn: () => {
        bus.dispatchSceneEvent({
          type: 'architecture.update',
          source: 'academician_02',
          payload: { component: 'smart_glass', property: 'tint', value: 'amber', duration: 1.5 },
        });
        keyword('分区智能调光');
      },
    },
    { t: 16.6, label: '学生倾听·视线', fn: () => characters.lookAt('student_01', 'academician_02') },
    {
      // ── 17–21s：聂院士提出结构方面建议 ──────────────────────
      t: 17.2,
      label: '聂院士点头',
      fn: () => {
        characters.playAction('academician_01', 'nod');
        characters.lookAt('academician_01', 'academician_02');
      },
    },
    {
      t: 18.2,
      label: '聂院士指向穹顶结构 + 发言',
      fn: () => {
        characters.lookAt('academician_01', '__dome__');
        speak(
          'academician_01',
          '这个方向可行。还需要考虑玻璃自重、分格尺寸和连接节点，尽量利用现有穹顶骨架。',
          2.8,
          'student_01',
          { pointArm: true, pitch: -1.3 },
        );
      },
    },
    { t: 18.4, label: '想法流·结构', fn: () => keyword('结构适配与轻量化') },
    {
      // ── 21–25s：学生总结，三人形成共识 ──────────────────────
      t: 21.2,
      label: '学生总结（点头）',
      fn: () => {
        characters.playAction('student_01', 'nod');
        characters.lookAt('student_01', 'academician_01');
      },
    },
    {
      t: 21.6,
      label: '学生总结发言',
      fn: () => {
        characters.playAction('student_01', 'speak', { duration: 3.3, target: 'academician_01' });
        speak(
          'student_01',
          '那我们就采用分区调光方案，既改善室内光环境，也保留外部景观。',
          3.4,
          'academician_01',
        );
        keyword('分区调光方案');
      },
    },
    {
      t: 22.6,
      label: '聂院士认可',
      fn: () => {
        characters.playAction('academician_01', 'nod', { duration: 1.6 });
        characters.lookAt('academician_01', 'student_01');
      },
    },
    {
      t: 23.1,
      label: '庄院士认可',
      fn: () => {
        characters.playAction('academician_02', 'nod', { duration: 1.6 });
        characters.lookAt('academician_02', 'student_01');
      },
    },
    { t: 23.6, label: '最终共识卡片', fn: () => ideaFlow.showConsensus() },
    {
      // ── 25–28s：展示最终建筑状态 ────────────────────────────
      t: 25.0,
      label: '三人共同观察建筑 + 镜头拉远（update 内推进）',
      fn: () => {
        characters.lookAt('student_01', '__dome__');
        characters.lookAt('academician_01', '__dome__');
        characters.lookAt('academician_02', '__dome__');
      },
    },
    { t: 26.3, label: '结尾字幕', fn: () => endCard.classList.add('is-shown') },
  ];

  let elapsed = -1; // -1 = 尚未开始
  let playing = false;
  let pullT = null; // 相机拉远进度
  const fired = new Set();

  function applyHomeCamera() {
    camera.position.set(...HOME.pos);
    controls.target.set(...HOME.tgt);
  }

  function reset() {
    elapsed = -1;
    playing = false;
    pullT = null;
    fired.clear();
    document.body.classList.remove('recording');
    endCard.classList.remove('is-shown');
    labels.hideAll();
    bubbles.clear();
    ideaFlow.reset();
    joinOverlay.reset();
    architecture.setGlassMode('normal', 0.05);
    // P3：复位后三人全部离场（等待桌面机器人接入事件逐个出现）
    for (const ctrl of characters.characters.values()) {
      ctrl.setPosition(ctrl.config.initialPosition);
      ctrl.setRotation(ctrl.config.initialRotation ?? 0);
      ctrl.lookAt(null);
      ctrl.playAction('idle');
      ctrl.setVisible(false);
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

  const tmpA = new THREE.Vector3(...HOME.pos);
  const tmpB = new THREE.Vector3(...PULLED.pos);
  const tmpC = new THREE.Vector3(...HOME.tgt);
  const tmpD = new THREE.Vector3(...PULLED.tgt);

  function update(dt) {
    if (!playing) return;
    elapsed += dt;

    for (const c of cues) {
      if (elapsed >= c.t && !fired.has(c)) {
        fired.add(c);
        c.fn();
      }
    }

    // 相机拉远（25–27.5s，easeInOut：抬升 + FOV 52→62）
    if (elapsed >= 25.0 && pullT === null) pullT = 0;
    if (pullT !== null && pullT < 1) {
      pullT = Math.min(1, pullT + dt / 2.5);
      const e = easeInOut(pullT);
      camera.position.copy(tmpA.lerpVectors(
        new THREE.Vector3(...HOME.pos),
        new THREE.Vector3(...PULLED.pos),
        e,
      ));
      controls.target.copy(tmpC.lerpVectors(
        new THREE.Vector3(...HOME.tgt),
        new THREE.Vector3(...PULLED.tgt),
        e,
      ));
      camera.fov = BASE_FOV + (PULL_FOV - BASE_FOV) * e;
      camera.updateProjectionMatrix();
    }

    if (elapsed >= DURATION) {
      playing = false; // 停在最终状态，等待录制收尾
    }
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
  };
}
