import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createEnvironment } from './environment.js';
import { createArchitecture } from './architecture.js';
import { createCharacters } from './characters/index.js';
import { createBubbleLayer } from './ui/bubbleLayer.js';
import { createIdeaFlow } from './ui/ideaFlow.js';
import { createIdentityLabels } from './ui/identityLabels.js';
import { createJoinOverlay } from './ui/joinOverlay.js';
import { createTimeline } from './timeline.js';
import { createFastTimeline } from './timeline5.js';
import { createSyncTimeline } from './timeline25.js';
import { ArchitectureState } from './architectureState.js';
import { createEventBus } from './events.js';
import { createUI } from './ui.js';

const canvas = document.getElementById('scene');
const stepMode = new URLSearchParams(location.search).has('step');
// 双屏模式（?screens=1）：同一画布横向拼接 左侧屏(939×1080) + 正面屏(1920×1080)，
// 两个相机渲染同一个 scene / 同一套建筑与人物状态（单 renderer 双视口，显存共享）。
const screensMode = new URLSearchParams(location.search).has('screens');
const SCREENS = { leftW: 939, frontW: 1920, h: 1080 };
const loading = document.getElementById('loading');

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
if (screensMode) {
  renderer.setSize(SCREENS.leftW + SCREENS.frontW, SCREENS.h);
  document.body.classList.add('screens');
} else {
  renderer.setSize(window.innerWidth, window.innerHeight);
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 6000);
// 左侧观察相机：与正面屏**完全同参数**的投影（16:9、fov52），置于同一主机位、
// 绕竖轴向左偏转 81.86°（= 正面屏水平 FOV）。渲染时取宽帧的右侧 939px 映射到左屏
// （renderLeft 中 viewport 负偏移实现裁切）——与原静态贴图 left.png 的构图完全一致，
// 左屏右缘视线 = 正屏左缘视线，接缝连续；四位人物都在正屏视锥方向，左屏为纯环境动态。
const LEFT_ANGLE = 81.86;
const leftCamera = new THREE.PerspectiveCamera(52, (16 / 9), 0.1, 6000);
leftCamera.position.set(0, 1.62, 6.15);
{
  const rad = (LEFT_ANGLE * Math.PI) / 180;
  leftCamera.lookAt(-6.85 * Math.sin(rad), 0.95, 6.15 - 6.85 * Math.cos(rad));
}
if (screensMode) {
  // 正面相机对准自己的视口（939..2859 的 1920×1080 段），而非整幅画布
  camera.aspect = SCREENS.frontW / SCREENS.h;
  camera.updateProjectionMatrix();
}

// 主摄像机：穹顶内部坐席高度，位于学生一侧偏后（P3 构图：
// 三人全部入画、学生面向镜头提问、两位院士 3/4 面向镜头，顺光）
const CAMERA_HOME = new THREE.Vector3(0, 1.62, 6.15);
const CAMERA_TARGET = new THREE.Vector3(0, 0.95, -0.7);
camera.position.copy(CAMERA_HOME);
camera.lookAt(CAMERA_TARGET);

const controls = new OrbitControls(camera, canvas);
controls.target.copy(CAMERA_TARGET);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 1.6;
controls.maxDistance = 13;
controls.maxPolarAngle = Math.PI * 0.495; // 不入地下
controls.minPolarAngle = Math.PI * 0.1; // 可仰视冠部采光口
controls.enablePan = false;
controls.update();

// 加载建筑参数
const schema = await fetch('./data/architecture.json').then((r) => r.json());
const architectureState = new ArchitectureState(schema);

const environment = createEnvironment(scene, renderer, 'mars');
const architecture = createArchitecture(scene, architectureState, environment);
const characters = createCharacters(scene, environment, { defaultVisible: !stepMode });

const bus = createEventBus({
  architectureState,
  handlers: {
    'architecture.update': (payload) => {
      // 智能玻璃：mode 型事件（dome_glass）
      if (payload.component === 'dome_glass') {
        architecture.setGlassMode(payload.mode, payload.duration ?? 1.5);
        return;
      }
      // 智能玻璃：tint 型事件（smart_glass，amber=遮阳 / clear=透明）
      if (payload.component === 'smart_glass') {
        architecture.setGlassMode(payload.value === 'amber' ? 'shade' : 'normal', payload.duration ?? 1.5);
        return;
      }
      architectureState.set(payload.component, payload.property, payload.value, payload.duration ?? 1.2);
    },
    'character.join': (payload) => {
      // P3：桌面机器人接入事件 → 分身淡入出现
      characters.join(payload.characterId ?? payload.id, payload.position, payload.duration ?? 1.2);
    },
    'character.move': (payload) => {
      characters.walkTo(payload.id, payload.to.x, payload.to.z);
    },
    'character.speak': (payload) => {
      characters.playAction(payload.id, 'speak', {
        duration: payload.duration ?? 2.6,
        target: payload.target,
        pointArm: payload.pointArm,
        pitch: payload.pitch,
      });
    },
    'character.gesture': (payload) => {
      if (payload.gesture === 'look') {
        characters.lookAt(payload.id, payload.target ?? null);
      } else {
        characters.playAction(payload.id, payload.gesture, {
          duration: payload.duration,
          target: payload.target,
        });
      }
    },
    'discussion.keyword_added': () => {
      // P2：想法流关键词
    },
    'camera.focus': () => {
      // P2/P3：分镜机位
    },
  },
});

const ui = createUI({
  bus,
  onReset() {
    architectureState.reset(false);
    architectureState.emit();
  },
});

// P2/P3：对话气泡只含正文；说话人由头顶悬浮标签高亮发光标识
// 快剪 preset：气泡字号放大（短句少字）
// 双屏模式：气泡 / 标签只出现在正面段，投影坐标偏移到 --front-x 起
const preset = new URLSearchParams(location.search).get('preset') ?? 'full';
const FRONT_VIEW = {
  offsetX: screensMode ? SCREENS.leftW : 0,
  width: screensMode ? SCREENS.frontW : null,
};
const bubbles = createBubbleLayer({
  container: document.body,
  camera,
  characters,
  onBubbleShow: (id) => labels.setSpeechHighlight(id, true),
  onBubbleEnd: (id) => labels.setSpeechHighlight(id, false),
  largeText: preset === 'fast',
  viewOffsetX: FRONT_VIEW.offsetX,
  viewWidth: FRONT_VIEW.width,
});
const ideaFlow = createIdeaFlow({ container: document.body, bus });
const labels = createIdentityLabels({
  container: document.body,
  camera,
  characters,
  viewOffsetX: FRONT_VIEW.offsetX,
  viewWidth: FRONT_VIEW.width,
});
const joinOverlay = createJoinOverlay({ container: document.body, bus, characters });
bus.on('character.speak', ({ id, text, duration } = {}) => {
  bubbles.show(id, text, duration ?? 4);
});

// P3：演示时间轴（full = 28s 正式版 / fast = 5s 快剪版 / sync = 25s 现实接入同步版）
const timeline =
  preset === 'fast'
    ? createFastTimeline({
        bus,
        characters,
        bubbles,
        labels,
        ideaFlow,
        joinOverlay,
        architecture,
        camera,
        controls,
        container: document.body,
      })
    : preset === 'sync'
      ? createSyncTimeline({
          bus,
          characters,
          bubbles,
          labels,
          ideaFlow,
          joinOverlay,
          architecture,
          camera,
          controls,
          container: document.body,
        })
      : createTimeline({
        bus,
        characters,
        bubbles,
        labels,
        ideaFlow,
        joinOverlay,
        architecture,
        camera,
        controls,
        container: document.body,
      });

// 暴露给控制台 / 未来适配器（不使用 eval，只接受数据对象）
window.dispatchSceneEvent = bus.dispatchSceneEvent;
window.__scene = {
  scene,
  camera,
  leftCamera,
  renderer,
  controls,
  architectureState,
  bus,
  architecture,
  characters,
  timeline,
  screens: screensMode ? SCREENS : null,
};

// 尺寸
function onResize() {
  if (screensMode) return; // 双屏画布固定 2859×1080
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', onResize);

// 渲染循环。
// ?step=1 录制模式：不启动 rAF，由 tools/record.mjs 逐帧调用
// window.__step(1/30) 确定性推进（30fps，无掉帧、无光标、无抖动）。
const clock = new THREE.Clock();
let elapsed = 0;

// 双视角渲染：两个相机读取同一 scene / 同一 architectureState（玻璃状态天然同步）。
// 单 renderer 分视口渲染，不复制场景与材质，显存共享。
function renderFront() {
  if (screensMode) {
    const { leftW, frontW, h } = SCREENS;
    renderer.setViewport(leftW, 0, frontW, h);
    renderer.setScissor(leftW, 0, frontW, h);
  }
  renderer.render(scene, camera);
}

function renderLeft() {
  if (!screensMode) return;
  const { leftW, h } = SCREENS;
  // 宽帧（1920×1080，aspect 16:9）的右侧 leftW 像素落在左屏：
  // viewport 负偏移 = -(宽帧宽 - 左屏宽)；scissor 限制只写左屏区域
  const frameW = Math.round((h * 16) / 9);
  renderer.setViewport(leftW - frameW, 0, frameW, h);
  renderer.setScissor(0, 0, leftW, h);
  renderer.render(scene, leftCamera);
}

function tick(dt) {
  elapsed += dt;
  architectureState.update(dt);
  architecture.update(dt);
  characters.update(dt, elapsed);
  timeline.update(dt);
  bubbles.update(dt);
  labels.update();
  joinOverlay.update(dt);
  environment.update(dt, elapsed);
  controls.update();
  if (screensMode) {
    renderer.setScissorTest(true);
    renderLeft();
    renderFront();
  } else {
    renderer.render(scene, camera);
  }
}

if (stepMode) {
  window.__step = (dt = 1 / 30) => tick(Math.min(dt, 0.05));
} else {
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    tick(dt);
    requestAnimationFrame(frame);
  }
  frame();
}

loading.classList.add('is-hidden');
