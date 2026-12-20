// 25 秒同步时间轴——与现实接入视频（25s，参考视频2）实测节奏对齐：
// 0–2.3s  现实：走廊走向设备；虚拟：女生 + 庄院士在场待机
// 2.3–8.5s 现实：男生操作设备；虚拟：男生 3.0s 起渐生成（6.4s 慢淡入）
// 8.4–9.4s 现实：男生走向桌位坐下 = 第一次接入完成 → 虚拟男生 9.4s 生成完成，回应
// 9.5–12.4s 现实：坐定；虚拟：收敛待机
// 12.4–15.9s 现实：男生操作桌上第二台设备 = 第二次接入 → 虚拟聂院士 12.5s 起 2s 淡入
// 15.6–20.7s 虚拟：四人讨论（每人一句，按专业身份分配，文案沿用原有）
// 20.9–22.4s 虚拟：想法流 01–04 依次点亮
// 22.3–24.3s 虚拟：穹顶智能调光（2s 过渡）→ 23.2s 共识卡，稳定至结尾
//
// 对话内容沿用项目既有文案 + 女生一句（外部景观怎么组织？）；调光沿用 smart_glass tint 事件。
// 镜头全程保持主机位；正面屏只保留标签/气泡/想法流/接入面板，左侧屏为纯环境动态。
const DURATION = 25;

// 开场在场：女生（student_02）+ 庄院士（academician_02）
const PRESENT_IDS = ['student_02', 'academician_02'];
// 本次接入序列（完成时刻对齐现实：男生坐下 9.4s、操作第二台设备 12.5–15.5s）
const JOIN_PLAN = [
  { id: 'student_01', t: 3.0, dur: 6.4, label: '男生逐渐生成' }, // 3.0–9.4s
  { id: 'academician_01', t: 12.5, dur: 2.0, label: '聂院士接入' }, // 12.5–14.5s
];
const SCHOLAR_ARCH = 'academician_02'; // 庄院士 · 建筑学院士
const SCHOLAR_CIVIL = 'academician_01'; // 聂院士 · 土木工程院士
const STUDENT_M = 'student_01'; // 男生
const STUDENT_F = 'student_02'; // 女生

export function createSyncTimeline({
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
  document.body.classList.add('recording');

  const join = (characterId, duration) =>
    bus.dispatchSceneEvent({
      type: 'character.join',
      source: 'desktop_robot',
      payload: { characterId, duration },
    });
  const speak = (id, text, duration, target) =>
    bus.dispatchSceneEvent({
      type: 'character.speak',
      source: id,
      payload: { id, text, duration, target },
    });
  const keyword = (kw) =>
    bus.dispatchSceneEvent({ type: 'discussion.keyword_added', source: 'timeline', payload: { keyword: kw } });

  const HOME_POS = [0, 1.62, 6.15];
  const HOME_TGT = [0, 0.95, -0.7];

  const cues = [
    { t: 0.02, label: 'recording', fn: () => {} },
    // ── 0–3s：两位已接入角色待机；接入面板：2 在线 + 男生/聂「连接中」──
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
        for (const plan of JOIN_PLAN) joinOverlay.setConnecting(plan.id);
      },
    },
    {
      t: 2.0,
      label: '在场两位微互动',
      fn: () => {
        characters.lookAt(STUDENT_F, SCHOLAR_ARCH);
        characters.lookAt(SCHOLAR_ARCH, STUDENT_F);
      },
    },
    // ── 3–7s：男生逐渐生成（4s 淡入，对应现实操作设备过程）──
    ...JOIN_PLAN.filter((p) => p.id === STUDENT_M).map((p) => ({
      t: p.t,
      label: p.label,
      fn: () => join(p.id, p.dur),
    })),
    // ── 9.4s：男生接入完成（对齐现实坐下）→ 回应 ──
    {
      t: 9.5,
      label: '男生接入完成',
      fn: () => {
        characters.lookAt(STUDENT_M, SCHOLAR_ARCH);
        characters.lookAt(STUDENT_F, STUDENT_M);
        characters.lookAt(SCHOLAR_ARCH, STUDENT_M);
        labels.show(STUDENT_M);
      },
    },
    { t: 10.4, label: '回应收敛', fn: () => {
      for (const ctrl of characters.characters.values()) ctrl.lookAt(null);
    } },
    // ── 12.5–14.5s：聂院士接入（对齐现实操作第二台设备）──
    ...JOIN_PLAN.filter((p) => p.id === SCHOLAR_CIVIL).map((p) => ({
      t: p.t,
      label: p.label,
      fn: () => join(p.id, p.dur),
    })),
    {
      t: 14.6,
      label: '聂接入完成 · 四人到齐',
      fn: () => {
        characters.lookAt(SCHOLAR_CIVIL, SCHOLAR_ARCH);
        for (const id of [STUDENT_M, STUDENT_F, SCHOLAR_ARCH]) characters.lookAt(id, SCHOLAR_CIVIL);
        labels.show(SCHOLAR_CIVIL);
      },
    },
    { t: 15.4, label: '回应收敛', fn: () => {
      for (const ctrl of characters.characters.values()) ctrl.lookAt(null);
    } },
    // ── 15.6–20.7s：四人共同讨论（每人一句，按专业身份分配）──
    {
      t: 15.6,
      label: '男生提问',
      fn: () => {
        characters.lookAt(STUDENT_M, SCHOLAR_ARCH);
        characters.playAction(STUDENT_M, 'speak', { duration: 0.9, target: SCHOLAR_ARCH });
        speak(STUDENT_M, '穹顶采光过强？', 0.9, SCHOLAR_ARCH);
      },
    },
    {
      t: 17.0,
      label: '女生提问外部景观',
      fn: () => {
        characters.lookAt(STUDENT_F, SCHOLAR_ARCH);
        characters.playAction(STUDENT_F, 'speak', { duration: 0.9, target: SCHOLAR_ARCH });
        speak(STUDENT_F, '外部景观怎么组织？', 0.9, SCHOLAR_ARCH);
      },
    },
    {
      t: 18.4,
      label: '庄院士提出调光方案',
      fn: () => {
        characters.lookAt(SCHOLAR_ARCH, STUDENT_M);
        characters.playAction(SCHOLAR_ARCH, 'speak', { duration: 1.0, target: STUDENT_M });
        speak(SCHOLAR_ARCH, '建议分区智能调光玻璃', 1.0, STUDENT_M);
      },
    },
    {
      t: 19.9,
      label: '聂院士回应结构',
      fn: () => {
        characters.lookAt(SCHOLAR_CIVIL, SCHOLAR_ARCH);
        characters.playAction(SCHOLAR_CIVIL, 'speak', { duration: 0.8, target: SCHOLAR_ARCH });
        speak(SCHOLAR_CIVIL, '结构分格适配骨架', 0.8, SCHOLAR_ARCH);
      },
    },
    // ── 20.9–25s：想法流按 01–04 更新 + 穹顶调光 + 共识 ──
    { t: 20.9, label: '想法流 01', fn: () => keyword('外部景观组织') },
    { t: 21.5, label: '想法流 02', fn: () => keyword('分区智能调光') },
    { t: 22.0, label: '想法流 03', fn: () => keyword('结构轻量化') },
    {
      t: 22.3,
      label: '穹顶智能调光（共识响应）',
      fn: () =>
        bus.dispatchSceneEvent({
          type: 'architecture.update',
          source: SCHOLAR_ARCH,
          payload: { component: 'smart_glass', property: 'tint', value: 'amber', duration: 2.0 },
        }),
    },
    { t: 22.4, label: '想法流 04', fn: () => keyword('自然采光与眩光控制') },
    { t: 23.2, label: '讨论共识', fn: () => ideaFlow.showConsensus() },
    {
      t: 24.6,
      label: '自然平视',
      fn: () => {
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
    get playing() {
      return playing;
    },
    get elapsed() {
      return elapsed;
    },
    duration: DURATION,
    preset: 'sync',
  };
}
