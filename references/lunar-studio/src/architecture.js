// 火星科研穹顶（Elysium Research Dome）
// 半球经纬网格穹顶 + 智能调光玻璃 + 下沉式环形讨论阶梯。
// 参照《火星讨论环境设定图》与《视角.svg》：穹顶直接落在原始地貌上，
// 主机位位于穹顶内部坐席高度，越过中央讨论区看向远处山带。
//
// 构件划分（每个都是独立 Group，由 ArchitectureState 单独驱动）：
//   roof               穹顶壳：玻璃屋面环带 + 基座石环梁 + 冠部采光口 + 智能调光玻璃
//   structural_columns 经纬网格结构：经线肋 + 纬线环 + 节点球（截面厚度可调）
//   discussion_area    下沉式环形讨论阶梯、椭圆讨论桌、坐垫、灯具、人物占位
//   vegetation         种植池与植物
//
// 智能玻璃通过统一事件入口切换：
//   dispatchSceneEvent({ type:'architecture.update', payload:{ component:'dome_glass', mode:'shade'|'normal', duration:2 }})
import * as THREE from 'three';
import { createFloorTexture, createStoneTexture, createFabricTexture } from './utils/textures.js';
import { mulberry32, clamp, lerp } from './utils/noise.js';

export const DIMS = {
  DOME_R: 8.6, // 穹顶基圆半径
  CROWN_Y: 6.7, // 冠顶默认高度
  DECK_Y: 0.045, // 室内石盘标高
  MERIDIANS: 16, // 主经线肋数
  RINGS: [7, 18, 29, 40, 50, 60, 69], // 纬线环仰角（deg）
  MAX_THETA: 76, // 玻璃壳顶仰角（采光口檐口）
  OCULUS_R: 2.08, // 冠部采光口半径
};

const { DOME_R, CROWN_Y, DECK_Y, MERIDIANS, RINGS, MAX_THETA, OCULUS_R } = DIMS;
const DEG = Math.PI / 180;

// 玻璃两种模式的目标参数（normal / shade）
const GLASS_MODES = {
  normal: { alpha: 0.08, tint: new THREE.Color('#dde6e2'), k: 0 },
  shade: { alpha: 0.58, tint: new THREE.Color('#c9853e'), k: 1 },
};

// 玻璃边缘暖色反光（克制的余晖脉冲 + shade 残留微光）
const EDGE_GLOW_COLOR = '#ffb35c';
const EDGE_GLOW_PULSE = 0.32; // 调光过程中的峰值强度
const EDGE_GLOW_REST = 0.12; // shade 模式下保留的微弱残留

// ────────────────────────────────────────────────────────────
// 穹顶剖面：仰角 θ → { 半径 r, 高度 y }
// ────────────────────────────────────────────────────────────
function domeProfile(thetaDeg, crownY, curvature) {
  const th = clamp(thetaDeg, 0, 90) * DEG;
  const r = DOME_R * Math.cos(th);
  const y = DECK_Y + (crownY - DECK_Y) * Math.pow(Math.sin(th), curvature);
  return { r, y };
}

// 极坐标点（φ 从 +X 轴向 +Z 方向度量）
function bandPoint(thetaDeg, phiDeg, crownY, curvature, out) {
  const { r, y } = domeProfile(thetaDeg, crownY, curvature);
  out.set(Math.cos(phiDeg * DEG) * r, y, Math.sin(phiDeg * DEG) * r);
  return out;
}

// ────────────────────────────────────────────────────────────
// 材质
// ────────────────────────────────────────────────────────────
function createGlass({ color, baseAlpha, tint }) {
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.05,
    metalness: 0,
    transparent: true,
    opacity: baseAlpha,
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
    depthWrite: false,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    ior: 1.45,
    reflectivity: 0.66,
    specularIntensity: 1,
  });
  const uniforms = {
    uBaseAlpha: { value: baseAlpha },
    uTint: { value: new THREE.Color(tint) },
    uTintK: { value: 0 },
  };
  mat.userData.uniforms = uniforms;
  mat.userData.setOpacity = (v) => {
    uniforms.uBaseAlpha.value = v;
    mat.opacity = Math.min(0.9, v);
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBaseAlpha = uniforms.uBaseAlpha;
    shader.uniforms.uTint = uniforms.uTint;
    shader.uniforms.uTintK = uniforms.uTintK;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uBaseAlpha;
         uniform vec3 uTint;
         uniform float uTintK;`,
      )
      // 在光照合成之前介入，才能在色调映射前得到线性的菲涅尔反射
      .replace(
        '#include <opaque_fragment>',
        `float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
         diffuseColor.a = clamp(uBaseAlpha + fres * 0.78, 0.0, 0.96);
         // shade 模式：玻璃表面整体染上琥珀古铜色（不依赖菲涅尔权重）
         diffuseColor.rgb = mix(diffuseColor.rgb, uTint, uTintK * 0.8);
         // 菲涅尔暖反射：normal 模式保持细腻反光，shade 模式增强
         float fresMix = fres * (0.5 + 0.35 * uTintK);
         outgoingLight = mix(outgoingLight, uTint * 1.4, fresMix);
         // 掠射角（面板边缘）二次方衰减的轻微暖色反光，shade 模式增强
         outgoingLight += uTint * fres * fres * 0.26 * uTintK;
         #include <opaque_fragment>`,
      );
  };
  return mat;
}

function makeMaterials() {
  return {
    steel: new THREE.MeshStandardMaterial({
      color: '#f7f4ee',
      roughness: 0.24,
      metalness: 0.36,
      envMapIntensity: 1.15,
    }),
    steelWarm: new THREE.MeshStandardMaterial({
      color: '#ded5c6',
      roughness: 0.48,
      metalness: 0.12,
      envMapIntensity: 0.7,
    }),
    node: new THREE.MeshStandardMaterial({
      color: '#efe9df',
      roughness: 0.34,
      metalness: 0.3,
      envMapIntensity: 1.0,
    }),
    // 玻璃面板边缘结构（经纬网格肋）专用材质：调光时做克制的暖色反光，
    // 独立实例，不影响其他共享 m.steel 的构件
    frameGlow: new THREE.MeshStandardMaterial({
      color: '#f7f4ee',
      roughness: 0.24,
      metalness: 0.36,
      envMapIntensity: 1.15,
      emissive: EDGE_GLOW_COLOR,
      emissiveIntensity: 0,
    }),
    stone: new THREE.MeshStandardMaterial({
      map: createStoneTexture('#dcc9b2'),
      color: '#e8dbc8',
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.4,
      side: THREE.DoubleSide,
    }),
    table: new THREE.MeshStandardMaterial({
      map: createStoneTexture('#c9b394'),
      color: '#d6c3a4',
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.25,
    }),
    deck: new THREE.MeshStandardMaterial({
      map: createFloorTexture(),
      color: '#cbbfab',
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.3,
    }),
    glass: createGlass({ color: '#f6fbfd', baseAlpha: GLASS_MODES.normal.alpha, tint: GLASS_MODES.normal.tint }),
    fabric: new THREE.MeshStandardMaterial({
      map: createFabricTexture('#d8c2a4'),
      color: '#d8c2a4',
      roughness: 0.95,
    }),
    fabricDark: new THREE.MeshStandardMaterial({
      map: createFabricTexture('#b3765a'),
      color: '#b3765a',
      roughness: 0.96,
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: '#6d8351',
      roughness: 0.9,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
    foliageDeep: new THREE.MeshStandardMaterial({
      color: '#4b6040',
      roughness: 0.92,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
    soil: new THREE.MeshStandardMaterial({ color: '#4f382c', roughness: 1 }),
    lamp: new THREE.MeshBasicMaterial({ color: '#ffe0b8' }),
    skin: new THREE.MeshStandardMaterial({ color: '#efc9a4', roughness: 0.7 }),
  };
}

// ────────────────────────────────────────────────────────────
// 建筑主体
// ────────────────────────────────────────────────────────────
export function createArchitecture(scene, state, env) {
  const root = new THREE.Group();
  root.name = 'architecture';
  scene.add(root);

  const m = makeMaterials();

  const components = {};
  for (const name of ['roof', 'structural_columns', 'discussion_area', 'vegetation']) {
    const g = new THREE.Group();
    g.name = name;
    components[name] = g;
    root.add(g);
  }

  const dome = buildDome(m);
  components.roof.add(dome.group);

  const discussion = buildDiscussion(m);
  components.discussion_area.add(discussion.group);

  const planting = buildPlanting(m);
  components.vegetation.add(planting.group);

  // 室内暖光（灯具与讨论区上方）—— 玻璃调光时同步联动压暗
  const interiorLights = [];
  for (const s of [
    { x: -3.4, y: 1.0, z: 2.6, i: 1.9 },
    { x: 3.2, y: 1.0, z: -2.6, i: 1.9 },
  ]) {
    const l = new THREE.PointLight(0xffc994, s.i, 8, 2);
    l.position.set(s.x, s.y, s.z);
    root.add(l);
    interiorLights.push({ light: l, base: s.i });
  }
  const fill = new THREE.PointLight(0xffdcbb, 1.5, 15, 2);
  fill.position.set(0, 5.0, 0.8);
  root.add(fill);
  interiorLights.push({ light: fill, base: 1.5 });

  // ── 智能玻璃调光（normal ↔ shade，平滑过渡）────────────────
  const glassMats = [m.glass, dome.crownMat];
  const glassState = { k: 0, from: 0, to: 0, t: 1, dur: 2 };
  let onDim = null;

  function applyGlass(k, pulse = 0) {
    const a = lerp(GLASS_MODES.normal.alpha, GLASS_MODES.shade.alpha, k);
    for (const mat of glassMats) {
      mat.userData.uniforms.uBaseAlpha.value = a;
      mat.opacity = Math.min(0.9, a);
      mat.userData.uniforms.uTint.value
        .copy(GLASS_MODES.normal.tint)
        .lerp(GLASS_MODES.shade.tint, k);
      mat.userData.uniforms.uTintK.value = k;
    }
    // 玻璃面板边缘（经纬网格肋）的暖色反光：调光过程脉冲 + shade 残留微光
    if (m.frameGlow) {
      m.frameGlow.emissiveIntensity = EDGE_GLOW_PULSE * pulse + EDGE_GLOW_REST * k;
    }
    // 室内补充光源联动压暗（人物保持清晰）
    for (const { light, base } of interiorLights) {
      light.intensity = base * (1 - 0.35 * k);
    }
    onDim?.(k);
  }

  // ── 状态应用 ──────────────────────────────────────────────
  let last = { h: -1, c: -1, t: -1 };

  function applyState(s) {
    const h = s.get('roof', 'height');
    const c = s.get('roof', 'curvature');
    const t = s.get('structural_columns', 'thickness');
    if (Math.abs(h - last.h) > 1e-4 || Math.abs(c - last.c) > 1e-4 || Math.abs(t - last.t) > 1e-4) {
      last = { h, c, t };
      dome.update(h, c, t);
    }
    discussion.setScale(s.get('discussion_area', 'scale'));
    planting.setScale(s.get('vegetation', 'scale'));
  }

  const unsubscribe = state.onChange(applyState);
  applyState(state);

  return {
    root,
    components,
    /** 智能玻璃：mode 'normal' | 'shade'，duration 秒平滑过渡 */
    setGlassMode(mode, duration = 1.5) {
      const target = mode === 'shade' ? 1 : 0;
      if (env?.setGlassDim) onDim = (k) => env.setGlassDim(k);
      glassState.from = glassState.k;
      glassState.to = target;
      glassState.t = 0;
      glassState.dur = Math.max(0.01, duration);
    },
    update(dt) {
      // 玻璃调光补间（easeInOut；边缘反光随进度先起后落）
      if (glassState.t < 1) {
        glassState.t = Math.min(1, glassState.t + dt / glassState.dur);
        const e = glassState.t < 0.5 ? 2 * glassState.t * glassState.t : 1 - Math.pow(-2 * glassState.t + 2, 2) / 2;
        glassState.k = lerp(glassState.from, glassState.to, e);
        applyGlass(glassState.k, Math.sin(Math.PI * glassState.t));
      }
      discussion.update(dt);
      planting.update(dt);
    },
    dispose() {
      unsubscribe();
      scene.remove(root);
      root.traverse((o) => {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((mat) => mat.dispose());
        else o.material?.dispose?.();
      });
    },
  };
}

// ────────────────────────────────────────────────────────────
// 穹顶壳：玻璃环带 + 基座石环 + 冠部采光口（高度 / 曲率 / 肋厚可调）
// ────────────────────────────────────────────────────────────
function buildDome(m) {
  const group = new THREE.Group();
  group.name = 'dome-shell';

  const RING_SEGS = 72;
  const LOW = 3; // 基座石环以上的玻璃起点仰角（deg）

  // 玻璃屋面：按纬度分带的参数化面片
  const bandDefs = [];
  const edges = [LOW, ...RINGS, MAX_THETA];
  for (let i = 0; i < edges.length - 1; i += 1) {
    bandDefs.push(makeBand(edges[i], edges[i + 1], RING_SEGS, 4));
    group.add(bandDefs[i].mesh);
  }

  // 基座石环：玻璃围护的实体基座，锚住穹顶与地貌的交线
  const baseR = domeProfile(LOW, CROWN_Y, 1).r;
  const BASE_H = 0.62;
  const baseWallGeo = new THREE.CylinderGeometry(baseR + 0.1, baseR + 0.2, BASE_H, RING_SEGS, 1, true);
  baseWallGeo.translate(0, BASE_H / 2, 0); // 底面锚定在原点，便于向上拉伸
  const baseWall = new THREE.Mesh(baseWallGeo, m.stone);
  baseWall.position.y = -0.16;
  baseWall.castShadow = true;
  baseWall.receiveShadow = true;
  group.add(baseWall);

  const baseCoping = new THREE.Mesh(new THREE.TorusGeometry(baseR + 0.12, 0.07, 10, RING_SEGS), m.steelWarm);
  baseCoping.rotation.x = Math.PI / 2;
  baseCoping.castShadow = true;
  group.add(baseCoping);

  // 室内地面石盘（穹顶内的完整地坪）
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(baseR + 0.05, baseR + 0.12, 0.12, RING_SEGS), m.deck);
  slab.position.y = -0.055;
  slab.receiveShadow = true;
  group.add(slab);

  // 经纬网格结构：经线肋 + 纬线环 + 节点球
  const SUB_MERIDIANS = 8; // 加密副肋
  const RIB_SEGS = 22;
  const ribs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    m.frameGlow,
    (MERIDIANS + SUB_MERIDIANS) * RIB_SEGS,
  );
  ribs.castShadow = true;
  ribs.receiveShadow = true;
  ribs.frustumCulled = false;
  group.add(ribs);

  const ringBars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m.frameGlow, RINGS.length * RING_SEGS);
  ringBars.castShadow = true;
  ringBars.frustumCulled = false;
  group.add(ringBars);

  const nodeCount = MERIDIANS * (RINGS.length + 2);
  const nodes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), m.node, nodeCount);
  nodes.castShadow = true;
  nodes.frustumCulled = false;
  group.add(nodes);

  // 冠部采光口：檐口环 + 径向撑杆 + 张力环 + 玻璃帽
  const crownRing = new THREE.Mesh(new THREE.TorusGeometry(OCULUS_R + 0.08, 0.09, 10, 48), m.steel);
  crownRing.rotation.x = Math.PI / 2;
  crownRing.castShadow = true;
  group.add(crownRing);

  const crownMat = createGlass({ color: '#eaf6fb', baseAlpha: GLASS_MODES.normal.alpha, tint: GLASS_MODES.normal.tint });
  const crownGlass = new THREE.Mesh(new THREE.CircleGeometry(OCULUS_R, 48), crownMat);
  crownGlass.rotation.x = -Math.PI / 2;
  crownGlass.renderOrder = 12;
  group.add(crownGlass);

  const crownBeams = [];
  for (let i = 0; i < 4; i += 1) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(OCULUS_R * 2, 0.06, 0.1), m.steel);
    beam.rotation.y = (i / 4) * Math.PI;
    crownBeams.push(beam);
    group.add(beam);
  }

  const tensionRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 8, 24), m.steelWarm);
  tensionRing.rotation.x = Math.PI / 2;
  group.add(tensionRing);

  // 檐口环梁 + 冠部径向撑杆（共用一个 InstancedMesh）
  const eaves = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m.steelWarm, RING_SEGS + 8);
  eaves.castShadow = true;
  eaves.frustumCulled = false;
  group.add(eaves);

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const dir = new THREE.Vector3();
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  function segment(inst, idx, a, b, w, h) {
    dir.subVectors(b, a);
    const len = dir.length();
    q.setFromUnitVectors(up, dir.normalize());
    dummy.position.addVectors(a, b).multiplyScalar(0.5);
    dummy.quaternion.copy(q);
    dummy.scale.set(w, len, h);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  }

  function update(crownY, curvature, thickness = 1) {
    const t = clamp(thickness, 0.7, 1.7);

    // 玻璃环带
    for (const bd of bandDefs) updateBand(bd, crownY, curvature);

    // 经线肋
    let idx = 0;
    const ribW = 0.085 * t;
    for (let mi = 0; mi < MERIDIANS + SUB_MERIDIANS; mi += 1) {
      const phi = (mi / (MERIDIANS + SUB_MERIDIANS)) * 360;
      for (let s = 0; s < RIB_SEGS; s += 1) {
        const t0 = LOW + ((MAX_THETA - LOW) * s) / RIB_SEGS;
        const t1 = LOW + ((MAX_THETA - LOW) * (s + 1)) / RIB_SEGS;
        bandPoint(t0, phi, crownY, curvature, tmpA);
        bandPoint(t1, phi, crownY, curvature, tmpB);
        tmpA.y -= ribW * 0.9;
        tmpB.y -= ribW * 0.9;
        segment(ribs, idx, tmpA, tmpB, ribW, ribW);
        idx += 1;
      }
    }
    ribs.instanceMatrix.needsUpdate = true;

    // 纬线环
    idx = 0;
    for (const ringDeg of RINGS) {
      for (let s = 0; s < RING_SEGS; s += 1) {
        const p0 = (s / RING_SEGS) * 360;
        const p1 = ((s + 1) / RING_SEGS) * 360;
        bandPoint(ringDeg, p0, crownY, curvature, tmpA);
        bandPoint(ringDeg, p1, crownY, curvature, tmpB);
        tmpA.y -= 0.05 * t;
        tmpB.y -= 0.05 * t;
        segment(ringBars, idx, tmpA, tmpB, 0.05 * t, 0.1 * t);
        idx += 1;
      }
    }
    ringBars.instanceMatrix.needsUpdate = true;

    // 节点球：纬线交点 + 檐口
    idx = 0;
    const nodeS = 0.095 * (0.55 + 0.45 * t);
    for (const ringDeg of RINGS) {
      const { r, y } = domeProfile(ringDeg, crownY, curvature);
      for (let mi = 0; mi < MERIDIANS; mi += 1) {
        const phi = (mi / MERIDIANS) * 360;
        dummy.position.set(Math.cos(phi * DEG) * r, y - 0.05, Math.sin(phi * DEG) * r);
        dummy.quaternion.identity();
        dummy.scale.setScalar(nodeS);
        dummy.updateMatrix();
        nodes.setMatrixAt(idx, dummy.matrix);
        idx += 1;
      }
    }
    {
      const { r, y } = domeProfile(MAX_THETA, crownY, curvature);
      for (let mi = 0; mi < MERIDIANS; mi += 1) {
        const phi = (mi / MERIDIANS) * 360;
        dummy.position.set(Math.cos(phi * DEG) * r, y, Math.sin(phi * DEG) * r);
        dummy.quaternion.identity();
        dummy.scale.setScalar(nodeS * 0.85);
        dummy.updateMatrix();
        nodes.setMatrixAt(idx, dummy.matrix);
        idx += 1;
      }
    }
    nodes.instanceMatrix.needsUpdate = true;
    nodes.count = idx; // 未填充的实例不渲染（否则单位球会堆在原点，从桌面鼓出）

    // 冠部构件
    const topY = domeProfile(90, crownY, curvature).y;
    const crownY2 = domeProfile(MAX_THETA, crownY, curvature).y;
    crownRing.position.y = crownY2;
    crownGlass.position.y = topY + 0.2;
    tensionRing.position.y = topY + 0.26;
    for (const beam of crownBeams) beam.position.y = topY + 0.22;

    idx = 0;
    // 冠部径向撑杆：檐口 → 中央张力环
    for (let mi = 0; mi < 8; mi += 1) {
      const phi = (mi / 8) * 360 + 22.5;
      bandPoint(MAX_THETA, phi, crownY, curvature, tmpA);
      pb.set(Math.cos(phi * DEG) * 0.32, topY + 0.24, Math.sin(phi * DEG) * 0.32);
      segment(eaves, idx, tmpA, pb, 0.045, 0.045);
      idx += 1;
    }
    // 檐口环梁
    for (let s = 0; s < RING_SEGS; s += 1) {
      const p0 = (s / RING_SEGS) * 360;
      const p1 = ((s + 1) / RING_SEGS) * 360;
      bandPoint(MAX_THETA, p0, crownY, curvature, tmpA);
      bandPoint(MAX_THETA, p1, crownY, curvature, tmpB);
      segment(eaves, idx, tmpA, tmpB, 0.06, 0.14);
      idx += 1;
    }
    eaves.instanceMatrix.needsUpdate = true;

    // 基座石环与地坪随半径微调
    const baseProfile = domeProfile(LOW, crownY, curvature);
    const s = baseProfile.r / baseR;
    baseWall.scale.set(s, 1, s);
    baseCoping.scale.setScalar(s);
    slab.scale.set(s, 1, s);
  }

  function makeBand(theta0, theta1, segs, vSegs) {
    const positions = new Float32Array((segs + 1) * (vSegs + 1) * 3);
    const uvs = new Float32Array((segs + 1) * (vSegs + 1) * 2);
    const indices = [];
    for (let i = 0; i <= segs; i += 1) {
      for (let j = 0; j <= vSegs; j += 1) {
        const k = i * (vSegs + 1) + j;
        uvs[k * 2] = i / segs;
        uvs[k * 2 + 1] = j / vSegs;
      }
    }
    for (let i = 0; i < segs; i += 1) {
      for (let j = 0; j < vSegs; j += 1) {
        const A = i * (vSegs + 1) + j;
        const B = (i + 1) * (vSegs + 1) + j;
        const C = (i + 1) * (vSegs + 1) + j + 1;
        const D = i * (vSegs + 1) + j + 1;
        indices.push(A, C, B, A, D, C);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, m.glass);
    mesh.renderOrder = 10;
    return { geo, mesh, theta0, theta1, segs, vSegs };
  }

  function updateBand(bd, crownY, curvature) {
    const pos = bd.geo.attributes.position;
    for (let i = 0; i <= bd.segs; i += 1) {
      const phi = (i / bd.segs) * Math.PI * 2;
      for (let j = 0; j <= bd.vSegs; j += 1) {
        const thDeg = bd.theta0 + (bd.theta1 - bd.theta0) * (j / bd.vSegs);
        const { r, y } = domeProfile(thDeg, crownY, curvature);
        pos.setXYZ(i * (bd.vSegs + 1) + j, Math.cos(phi) * r, y, Math.sin(phi) * r);
      }
    }
    pos.needsUpdate = true;
    bd.geo.computeVertexNormals();
    bd.geo.computeBoundingSphere();
  }

  update(CROWN_Y, 1, 1);

  return { group, update, crownMat };
}

// ────────────────────────────────────────────────────────────
// 讨论区：同心石台阶平台 + 椭圆桌 + 坐垫（沿用上一版地面设计）
// ────────────────────────────────────────────────────────────
function buildDiscussion(m) {
  const group = new THREE.Group();
  group.name = 'discussion';

  const step1 = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.75, 0.14, 64), m.stone);
  step1.position.y = 0.07;
  step1.receiveShadow = true;
  step1.castShadow = true;
  group.add(step1);

  const step2 = new THREE.Mesh(new THREE.CylinderGeometry(3.9, 4.0, 0.14, 64), m.stone);
  step2.position.y = 0.21;
  step2.receiveShadow = true;
  step2.castShadow = true;
  group.add(step2);

  const floor = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.35, 0.03, 64), m.deck);
  floor.position.y = 0.3;
  floor.receiveShadow = true;
  group.add(floor);

  // 椭圆讨论桌（视角.svg 的中央椭圆桌）
  // 椭圆在几何层面烘焙（而不是 mesh.scale），避免非均匀缩放弄斜顶面法线
  const tableGeo = new THREE.CylinderGeometry(1.5, 1.55, 0.07, 56);
  tableGeo.scale(1, 1, 0.6);
  tableGeo.computeVertexNormals();
  const table = new THREE.Mesh(tableGeo, m.table);
  table.position.y = 0.75;
  table.castShadow = true;
  table.receiveShadow = true;
  group.add(table);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.34, 12), m.steelWarm);
  stem.position.y = 0.56;
  group.add(stem);

  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.08, 24), m.steelWarm);
  foot.position.y = 0.42;
  foot.castShadow = true;
  group.add(foot);

  // 桌缘发光条（椭圆同样在几何层面烘焙）
  const glowGeo = new THREE.TorusGeometry(1.5, 0.013, 6, 56);
  glowGeo.rotateX(Math.PI / 2);
  glowGeo.scale(1, 1, 0.6);
  const glow = new THREE.Mesh(glowGeo, m.lamp);
  glow.position.y = 0.715;
  group.add(glow);

  // 台阶地灯带（设定图元素）
  for (const [r, y] of [
    [4.62, 0.145],
    [3.95, 0.285],
  ]) {
    const strip = new THREE.Mesh(new THREE.TorusGeometry(r, 0.011, 5, 64), m.lamp);
    strip.rotation.x = Math.PI / 2;
    strip.position.y = y;
    group.add(strip);
  }

  // 坐垫（动森风圆润软垫，环绕讨论区）
  const cushionGeo = new THREE.SphereGeometry(0.46, 20, 12);
  cushionGeo.scale(1, 0.34, 1);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    const cushion = new THREE.Mesh(cushionGeo, i % 3 === 0 ? m.fabricDark : m.fabric);
    cushion.position.set(Math.cos(a) * 2.95, 0.34, Math.sin(a) * 2.95);
    cushion.rotation.y = -a + Math.PI / 2;
    cushion.castShadow = true;
    cushion.receiveShadow = true;
    group.add(cushion);
  }

  // 球形地灯（设定图元素）
  for (const [x, z] of [
    [-4.1, 2.9],
    [4.1, -2.8],
    [-3.6, -3.4],
    [-4.6, -0.4],
  ]) {
    const lamp = buildLamp(m);
    lamp.position.set(x, 0.02, z);
    group.add(lamp);
  }

  let current = 1;
  let target = 1;
  return {
    group,
    setScale(v) {
      target = v;
      if (Math.abs(v - 1) < 1e-4) {
        current = 1;
        group.scale.setScalar(1);
      }
    },
    update(dt) {
      if (Math.abs(current - target) < 1e-4) return;
      current += (target - current) * (1 - Math.exp(-dt * 3.2));
      group.scale.setScalar(current);
    },
  };
}

function buildLamp(m) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.032, 12), m.steelWarm);
  g.add(base);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.54, 8), m.steelWarm);
  stem.position.y = 0.29;
  stem.castShadow = true;
  g.add(stem);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), m.lamp);
  globe.position.y = 0.63;
  g.add(globe);
  return g;
}

// ────────────────────────────────────────────────────────────
// 种植：种植池（外围地坪，避开讨论阶梯）
// ────────────────────────────────────────────────────────────
function buildPlanting(m) {
  const group = new THREE.Group();
  group.name = 'planting';
  const rand = mulberry32(2029);

  const beds = [
    { x: -6.1, z: 3.4, r: 0.85 },
    { x: 3.6, z: -5.9, r: 0.8 },
    { x: -5.9, z: -3.6, r: 0.7 },
    { x: 6.2, z: -3.3, r: 0.7 },
    { x: -4.4, z: -1.6, r: 0.5 },
  ];

  const plants = [];
  for (const b of beds) {
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r * 0.72, 0.4, 22), m.stone);
    bowl.position.set(b.x, 0.2, b.z);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    group.add(bowl);

    const soil = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.9, b.r * 0.9, 0.04, 22), m.soil);
    soil.position.set(b.x, 0.39, b.z);
    group.add(soil);

    const bush = makeBush(m, rand, b.r);
    bush.position.set(b.x, 0.39, b.z);
    group.add(bush);
    plants.push(bush);
  }

  let current = 1;
  let target = 1;
  return {
    group,
    setScale(v) {
      target = v;
      if (Math.abs(v - 1) < 1e-4) {
        current = 1;
        group.scale.setScalar(1);
      }
    },
    update(dt) {
      if (Math.abs(current - target) < 1e-4) return;
      current += (target - current) * (1 - Math.exp(-dt * 3));
      for (const p of plants) p.scale.setScalar(current);
    },
  };
}

function makeBush(m, rand, radius) {
  const g = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.038, 1, 3, 1, true);
  bladeGeo.translate(0, 0.5, 0);
  for (let i = 0; i < 18; i += 1) {
    const a = rand() * Math.PI * 2;
    const lean = 0.18 + rand() * 0.5;
    const h = 0.36 + rand() * 0.58;
    const blade = new THREE.Mesh(bladeGeo, i % 3 === 0 ? m.foliageDeep : m.foliage);
    blade.position.set(Math.cos(a) * radius * 0.18, 0, Math.sin(a) * radius * 0.18);
    blade.rotation.set(Math.cos(a) * lean, a, Math.sin(a) * lean);
    blade.scale.set(1, h, 0.45);
    blade.castShadow = true;
    g.add(blade);
  }
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.36, 1), m.foliageDeep);
  core.position.y = 0.22;
  core.scale.y = 0.52;
  core.castShadow = true;
  g.add(core);
  return g;
}

