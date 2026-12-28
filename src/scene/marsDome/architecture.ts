// 火星科研穹顶建筑模块（移植自 references/lunar-studio/src/architecture.js）。
// 半球经纬网格穹顶 + 智能调光玻璃 + 抬升式环形讨论区 + 种植池。
// 默认参数静态烘焙；保留玻璃 normal/shade 调光状态机与灯光联动。
import * as THREE from "three";
import {
  createFloorTexture,
  createStoneTexture,
  createFabricTexture,
} from "./textures";
import { mulberry32, clamp, lerp, smoothstep } from "./noise";
import { DISCUSSION_STAGE_DATA, DOME_SCALE } from "./stage";
import { createMarsMiniature } from "./miniature";

export const DIMS = {
  DOME_R: 8.6,
  CROWN_Y: 6.7,
  DECK_Y: 0.045,
  MERIDIANS: 16,
  RINGS: [7, 18, 29, 40, 50, 60, 69],
  MAX_THETA: 76,
  OCULUS_R: 2.08,
};

const { DOME_R, CROWN_Y, DECK_Y, MERIDIANS, RINGS, MAX_THETA, OCULUS_R } = DIMS;
const DEG = Math.PI / 180;

const GLASS_MODES = {
  normal: { alpha: 0.08, tint: new THREE.Color("#dde6e2"), k: 0 },
  shade: { alpha: 0.58, tint: new THREE.Color("#c9853e"), k: 1 },
};

const EDGE_GLOW_COLOR = "#ffb35c";
const EDGE_GLOW_PULSE = 0.32;
const EDGE_GLOW_REST = 0.12;

function domeProfile(thetaDeg: number, crownY = CROWN_Y, curvature = 1) {
  const th = clamp(thetaDeg, 0, 90) * DEG;
  const r = DOME_R * Math.cos(th);
  const y = DECK_Y + (crownY - DECK_Y) * Math.pow(Math.sin(th), curvature);
  return { r, y };
}

function bandPoint(
  thetaDeg: number,
  phiDeg: number,
  crownY: number,
  curvature: number,
  out: THREE.Vector3,
) {
  const { r, y } = domeProfile(thetaDeg, crownY, curvature);
  out.set(Math.cos(phiDeg * DEG) * r, y, Math.sin(phiDeg * DEG) * r);
  return out;
}

// ────────────────────────────────────────────────────────────
// 材质
// ────────────────────────────────────────────────────────────
function createGlass({
  color,
  baseAlpha,
  tint,
}: {
  color: string;
  baseAlpha: number;
  tint: THREE.Color;
}) {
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
    uReveal: { value: 0 },
    uBaseAlpha: { value: baseAlpha },
    uTint: { value: new THREE.Color(tint) },
    uTintK: { value: 0 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniforms.uReveal;
    shader.uniforms.uBaseAlpha = uniforms.uBaseAlpha;
    shader.uniforms.uTint = uniforms.uTint;
    shader.uniforms.uTintK = uniforms.uTintK;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uReveal;
         uniform float uBaseAlpha;
         uniform vec3 uTint;
         uniform float uTintK;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
         diffuseColor.a = uReveal * clamp(uBaseAlpha + fres * 0.78, 0.0, 0.96);
         diffuseColor.rgb = mix(diffuseColor.rgb, uTint, uTintK * 0.8);
         float fresMix = fres * (0.5 + 0.35 * uTintK);
         outgoingLight = mix(outgoingLight, uTint * 1.4, fresMix);
         outgoingLight += uTint * fres * fres * 0.26 * uTintK;
         #include <opaque_fragment>`,
      );
  };
  return mat;
}

function makeMaterials() {
  return {
    steel: new THREE.MeshStandardMaterial({
      color: "#f7f4ee",
      roughness: 0.24,
      metalness: 0.36,
      envMapIntensity: 1.15,
    }),
    steelWarm: new THREE.MeshStandardMaterial({
      color: "#ded5c6",
      roughness: 0.48,
      metalness: 0.12,
      envMapIntensity: 0.7,
    }),
    node: new THREE.MeshStandardMaterial({
      color: "#efe9df",
      roughness: 0.34,
      metalness: 0.3,
      envMapIntensity: 1.0,
    }),
    frameGlow: new THREE.MeshStandardMaterial({
      color: "#f7f4ee",
      roughness: 0.24,
      metalness: 0.36,
      envMapIntensity: 1.15,
      emissive: EDGE_GLOW_COLOR,
      emissiveIntensity: 0,
    }),
    stone: new THREE.MeshStandardMaterial({
      map: createStoneTexture("#dcc9b2"),
      color: "#e8dbc8",
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.4,
      side: THREE.DoubleSide,
    }),
    table: new THREE.MeshStandardMaterial({
      map: createStoneTexture("#c9b394"),
      color: "#d6c3a4",
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.25,
    }),
    deck: new THREE.MeshStandardMaterial({
      map: createFloorTexture(),
      color: "#cbbfab",
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.3,
    }),
    fabric: new THREE.MeshStandardMaterial({
      map: createFabricTexture("#d8c2a4"),
      color: "#d8c2a4",
      roughness: 0.95,
    }),
    fabricDark: new THREE.MeshStandardMaterial({
      map: createFabricTexture("#b3765a"),
      color: "#b3765a",
      roughness: 0.96,
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: "#6d8351",
      roughness: 0.9,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
    foliageDeep: new THREE.MeshStandardMaterial({
      color: "#4b6040",
      roughness: 0.92,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
    soil: new THREE.MeshStandardMaterial({ color: "#4f382c", roughness: 1 }),
    lamp: new THREE.MeshBasicMaterial({ color: "#ffe0b8" }),
  };
}

type Materials = ReturnType<typeof makeMaterials>;

// ────────────────────────────────────────────────────────────
// 穹顶壳：玻璃环带 + 基座石环 + 冠部采光口
// ────────────────────────────────────────────────────────────
// 按圆周顺序排列三角形，使 drawRange 能逐段画出完整截面的金属环。
function ringSweep(mesh: THREE.Mesh<THREE.TorusGeometry>) {
  const { radialSegments, tubularSegments } = mesh.geometry.parameters;
  const index = mesh.geometry.getIndex()!;
  const source = index.array.slice();
  let offset = 0;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const start = (j * tubularSegments + i) * 6;
      index.array.set(source.subarray(start, start + 6), offset);
      offset += 6;
    }
  }
  return (fraction: number) => {
    mesh.visible = fraction > 0;
    mesh.geometry.setDrawRange(0, Math.ceil(tubularSegments * fraction) * radialSegments * 6);
  };
}

// 从完整姿态计算每一帧，跳过未开工的实例，避免零长度构件和累计误差。
function growthBatch(mesh: THREE.InstancedMesh, joints = false) {
  const originals = Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(i, matrix);
    return matrix;
  });
  const local = new THREE.Matrix4();
  const pose = new THREE.Matrix4();
  const white = new THREE.Color(1, 1, 1);
  const hot = new THREE.Color(3.5, 0.75, 0.12);
  const color = new THREE.Color();
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, white);
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  return (time: number, start: (i: number) => number, duration: number) => {
    let count = 0;
    for (let i = 0; i < originals.length; i++) {
      const age = time - start(i);
      if (age <= 0) continue;
      const k = Math.min(1, age / duration);
      if (k === 1) {
        mesh.setMatrixAt(count, originals[i]);
      } else {
        // 钢梁沿局部 Y 轴延伸，固定下端；节点球从中心长出。
        if (joints) local.makeScale(k, k, k);
        else local.makeScale(1, k, 1).setPosition(0, (k - 1) / 2, 0);
        mesh.setMatrixAt(count, pose.multiplyMatrices(originals[i], local));
      }
      mesh.setColorAt(count++, color.copy(hot).lerp(white, smoothstep(0, 0.22, age)));
    }
    mesh.visible = count > 0;
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  };
}

function buildDome(m: Materials) {
  const group = new THREE.Group();
  group.name = "dome-shell";

  // 生长前沿的实例颜色由橙色过渡到白色，完成时只保留原有调光发光量。
  m.frameGlow.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
       #ifdef USE_COLOR
         totalEmissiveRadiance += vec3(1.0, 0.45, 0.07) * (1.0 - vColor.b);
       #endif`,
    );
  };

  const RING_SEGS = 72;
  const LOW = 3;

  // 基座石环
  const baseR = domeProfile(LOW, CROWN_Y, 1).r;
  const BASE_H = 0.62;
  const baseWallGeo = new THREE.CylinderGeometry(
    baseR + 0.1,
    baseR + 0.2,
    BASE_H,
    RING_SEGS,
    1,
    true,
  );
  baseWallGeo.translate(0, BASE_H / 2, 0);
  const baseWall = new THREE.Mesh(baseWallGeo, m.stone);
  baseWall.position.y = -0.16;
  baseWall.castShadow = true;
  baseWall.receiveShadow = true;
  group.add(baseWall);

  const baseCoping = new THREE.Mesh(
    new THREE.TorusGeometry(baseR + 0.12, 0.07, 10, RING_SEGS),
    m.steelWarm.clone(),
  );
  baseCoping.material.emissive.set(EDGE_GLOW_COLOR);
  baseCoping.rotation.x = Math.PI / 2;
  baseCoping.castShadow = true;
  group.add(baseCoping);

  // 室内地面石盘：中心岛（桌/人物区，世界半径约 4.3m）保持地面高度，
  // 外围两圈下沉台阶（世界深度 0.15/0.29m），找回参考项目的环形层次。
  // 本组整体被 domeWrap 缩放 DOME_SCALE，以下均为局部单位（除以 DOME_SCALE）。
  const islandR = 4.3 / DOME_SCALE;
  const midR = 5.55 / DOME_SCALE;
  const pitR = 6.8 / DOME_SCALE;
  const slabTopY = -0.01;
  const step1Y = -0.15 / DOME_SCALE;
  const step2Y = -0.29 / DOME_SCALE;

  const wallMat = m.stone.clone();
  wallMat.side = THREE.DoubleSide;
  // 台阶沿用原舞台材质：石台阶（stone）+ 室内地坪（deck）
  const floorRing = (inner: number, outer: number, y: number, mat: THREE.Material) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 72),
      mat,
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y;
    ring.receiveShadow = true;
    return ring;
  };
  const pitWall = (r: number, top: number, bottom: number) => {
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, top - bottom, 72, 1, true),
      wallMat,
    );
    wall.position.y = (top + bottom) / 2;
    wall.receiveShadow = true;
    wall.castShadow = true;
    return wall;
  };

  // 外围地面环（与原石盘顶面同高，室内地坪材质）
  group.add(floorRing(pitR, baseR + 0.12, slabTopY, m.deck));
  // 由中心岛向外逐级下沉：内环 -0.15，外环（坑底）-0.29，台阶面用石材
  group.add(floorRing(islandR, midR, step1Y, m.stone));
  group.add(pitWall(midR, step1Y, step2Y));
  group.add(floorRing(midR, pitR, step2Y, m.stone));
  group.add(pitWall(pitR, slabTopY, step2Y));
  // 中心岛：柱体顶面即地面高度（室内地坪材质），侧壁为最内圈台阶立面
  const bottomY = step2Y - 0.04;
  const island = new THREE.Mesh(
    new THREE.CylinderGeometry(islandR, islandR, slabTopY - bottomY, 72),
    m.deck,
  );
  island.position.y = (slabTopY + bottomY) / 2;
  island.receiveShadow = true;
  island.castShadow = true;
  group.add(island);

  // 恢复原舞台的 8 个坐垫小圆饼，摆在第一级下沉台阶上（世界半径约 4.9）
  const cushionGeo = new THREE.SphereGeometry(0.46, 20, 12);
  cushionGeo.scale(1, 0.34, 1);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    const cushion = new THREE.Mesh(
      cushionGeo,
      i % 3 === 0 ? m.fabricDark : m.fabric,
    );
    cushion.position.set(Math.cos(a) * 4.9, step1Y + 0.025, Math.sin(a) * 4.9);
    cushion.rotation.y = -a + Math.PI / 2;
    cushion.castShadow = true;
    cushion.receiveShadow = true;
    group.add(cushion);
  }

  // 经纬网格结构：经线肋 + 纬线环 + 节点球
  const SUB_MERIDIANS = 8;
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

  const ringBars = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    m.frameGlow,
    RINGS.length * RING_SEGS,
  );
  ringBars.castShadow = true;
  ringBars.frustumCulled = false;
  group.add(ringBars);

  const nodeCount = MERIDIANS * (RINGS.length + 2);
  const nodes = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 10, 8),
    m.node,
    nodeCount,
  );
  nodes.castShadow = true;
  nodes.frustumCulled = false;
  group.add(nodes);

  // 冠部采光口
  const crownRing = new THREE.Mesh(
    new THREE.TorusGeometry(OCULUS_R + 0.08, 0.09, 10, 48),
    m.steel,
  );
  crownRing.rotation.x = Math.PI / 2;
  crownRing.castShadow = true;
  group.add(crownRing);

  const crownBeams: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i += 1) {
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(OCULUS_R * 2, 0.06, 0.1),
      m.steel,
    );
    beam.rotation.y = (i / 4) * Math.PI;
    crownBeams.push(beam);
    group.add(beam);
  }

  const tensionRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.045, 8, 24),
    m.steelWarm,
  );
  tensionRing.rotation.x = Math.PI / 2;
  group.add(tensionRing);

  const eaves = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    m.steelWarm,
    RING_SEGS + 8,
  );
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

  function segment(
    inst: THREE.InstancedMesh,
    idx: number,
    a: THREE.Vector3,
    b: THREE.Vector3,
    w: number,
    h: number,
  ) {
    dir.subVectors(b, a);
    const len = dir.length();
    q.setFromUnitVectors(up, dir.normalize());
    dummy.position.addVectors(a, b).multiplyScalar(0.5);
    dummy.quaternion.copy(q);
    dummy.scale.set(w, len, h);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  }

  const crownY = CROWN_Y;
  const curvature = 1;
  const t = 1;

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

  // 节点球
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
  nodes.count = idx;

  // 冠部构件
  const topY = domeProfile(90, crownY, curvature).y;
  crownRing.position.y = domeProfile(MAX_THETA, crownY, curvature).y;
  tensionRing.position.y = topY + 0.26;
  for (const beam of crownBeams) beam.position.y = topY + 0.22;

  idx = 0;
  for (let mi = 0; mi < 8; mi += 1) {
    const phi = (mi / 8) * 360 + 22.5;
    bandPoint(MAX_THETA, phi, crownY, curvature, tmpA);
    pb.set(Math.cos(phi * DEG) * 0.32, topY + 0.24, Math.sin(phi * DEG) * 0.32);
    segment(eaves, idx, tmpA, pb, 0.045, 0.045);
    idx += 1;
  }
  for (let s = 0; s < RING_SEGS; s += 1) {
    const p0 = (s / RING_SEGS) * 360;
    const p1 = ((s + 1) / RING_SEGS) * 360;
    bandPoint(MAX_THETA, p0, crownY, curvature, tmpA);
    bandPoint(MAX_THETA, p1, crownY, curvature, tmpB);
    segment(eaves, idx, tmpA, tmpB, 0.06, 0.14);
    idx += 1;
  }
  eaves.instanceMatrix.needsUpdate = true;

  const base = ringSweep(baseCoping);
  const crown = ringSweep(crownRing);
  const tension = ringSweep(tensionRing);
  const growRibs = growthBatch(ribs);
  const growRings = growthBatch(ringBars);
  const growNodes = growthBatch(nodes, true);
  const growEaves = growthBatch(eaves);
  // 按肋条的弧段定位每层环梁，反向播放即拆除。
  const step = 3.4 / RIB_SEGS;
  const arrival = RINGS.map(deg => 0.4 + 3.4 * (deg - LOW) / (MAX_THETA - LOW));
  const ribStart = (i: number) => 0.4 + (i % RIB_SEGS) * step;
  const ringStart = (i: number) =>
    arrival[Math.floor(i / RING_SEGS)] + (i % RING_SEGS) * 0.42 / RING_SEGS;
  const nodeStart = (i: number) =>
    (arrival[Math.floor(i / MERIDIANS)] ?? 3.8) + (i % MERIDIANS) * 0.42 / MERIDIANS;
  // 前八根为向心支撑，其余为沿冠环周向连接的短梁。
  const eaveStart = (i: number) =>
    i < 8 ? 4.08 : 3.8 + (i - 8) * 0.28 / RING_SEGS;

  function setProgress(progress: number) {
    const time = progress * 4.5;
    base(smoothstep(0, 0.4, time));
    baseCoping.material.emissiveIntensity = 0.65 * (1 - smoothstep(0.4, 0.8, time));
    growRibs(time, ribStart, step);
    growRings(time, ringStart, 0.42 / RING_SEGS);
    growNodes(time, nodeStart, 0.1);
    crown(smoothstep(3.8, 4.08, time));
    growEaves(time, eaveStart, 0.22);
    tension(smoothstep(4.28, 4.5, time));
    const k = smoothstep(4.08, 4.48, time);
    for (const beam of crownBeams) {
      beam.visible = k > 0;
      beam.scale.x = k;
      beam.position.set(0, topY + 0.22, 0);
      beam.translateX((k - 1) * OCULUS_R);
    }
    // 当前施工前沿，也是桌面缩尺模型的可拾取高度。
    const theta = lerp(LOW, MAX_THETA, clamp((time - ribStart(0)) / (step * RIB_SEGS), 0, 1));
    return lerp(domeProfile(theta).y, topY + 0.26, k);
  }

  // 建设只生成钢架。首次主动调光时才创建围护层，后续切换复用。
  function createGlazing() {
    const layer = new THREE.Group();
    layer.visible = false;
    const defaults = {
      baseAlpha: GLASS_MODES.normal.alpha,
      tint: GLASS_MODES.normal.tint,
    };
    const bandMat = createGlass({ color: "#f6fbfd", ...defaults });
    const crownMat = createGlass({ color: "#eaf6fb", ...defaults });
    const edges = [LOW, ...RINGS, MAX_THETA];
    for (let i = 0; i < edges.length - 1; i++) {
      const band = makeBand(edges[i], edges[i + 1], RING_SEGS, 4, bandMat);
      updateBand(band, CROWN_Y, 1);
      layer.add(band.mesh);
    }
    const cap = new THREE.Mesh(new THREE.CircleGeometry(OCULUS_R, 48), crownMat);
    cap.rotation.x = -Math.PI / 2;
    cap.position.y = topY + 0.2;
    cap.renderOrder = 12;
    layer.add(cap);
    group.add(layer);
    return { layer, materials: [bandMat, crownMat] };
  }

  return { group, baseWall, bottomY, createGlazing, setProgress };
}

function makeBand(
  theta0: number,
  theta1: number,
  segs: number,
  vSegs: number,
  material: THREE.Material,
) {
  const positions = new Float32Array((segs + 1) * (vSegs + 1) * 3);
  const uvs = new Float32Array((segs + 1) * (vSegs + 1) * 2);
  const indices: number[] = [];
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
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return {
    geo,
    mesh: new THREE.Mesh(geo, material),
    theta0,
    theta1,
    segs,
    vSegs,
  };
}

function updateBand(
  bd: {
    geo: THREE.BufferGeometry;
    mesh: THREE.Mesh;
    theta0: number;
    theta1: number;
    segs: number;
    vSegs: number;
  },
  crownY: number,
  curvature: number,
) {
  const pos = bd.geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i <= bd.segs; i += 1) {
    const phi = (i / bd.segs) * Math.PI * 2;
    for (let j = 0; j <= bd.vSegs; j += 1) {
      const thDeg = bd.theta0 + ((bd.theta1 - bd.theta0) * j) / bd.vSegs;
      const { r, y } = domeProfile(thDeg, crownY, curvature);
      pos.setXYZ(i * (bd.vSegs + 1) + j, Math.cos(phi) * r, y, Math.sin(phi) * r);
    }
  }
  pos.needsUpdate = true;
  bd.geo.computeVertexNormals();
  bd.geo.computeBoundingSphere();
}

// ────────────────────────────────────────────────────────────
// 讨论区：与教室一致的矩形桌（世界尺度，不随穹顶缩放）
// ────────────────────────────────────────────────────────────
function buildDiscussion(m: Materials) {
  const group = new THREE.Group();
  group.name = "discussion";

  const { top, legs } = DISCUSSION_STAGE_DATA.table;
  const table = new THREE.Mesh(new THREE.BoxGeometry(...top.size), m.table);
  table.position.set(...top.position);
  table.castShadow = true;
  table.receiveShadow = true;
  group.add(table);

  for (const x of legs.xs)
    for (const z of legs.zs) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(...legs.size),
        m.steelWarm,
      );
      leg.position.set(x, legs.y, z);
      leg.castShadow = true;
      group.add(leg);
    }

  // 落地灯移到下沉台阶外圈（r≈7），落在石盘外环顶面（世界 -0.0175）
  for (const [x, z] of [
    [-6.2, 4.4],
    [6.2, -4.2],
    [-5.6, -5.1],
    [-7.2, -0.6],
  ]) {
    const lamp = buildLamp(m);
    lamp.position.set(x, -0.005, z);
    group.add(lamp);
  }

  return { group, table };
}

function buildLamp(m: Materials) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.15, 0.032, 12),
    m.steelWarm,
  );
  g.add(base);
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.54, 8),
    m.steelWarm,
  );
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
function buildPlanting(m: Materials) {
  const group = new THREE.Group();
  group.name = "planting";
  const rand = mulberry32(2029);

  const beds = [
    { x: -6.1, z: 3.4, r: 0.85 },
    { x: 3.6, z: -5.9, r: 0.8 },
    { x: -5.9, z: -3.6, r: 0.7 },
    { x: 6.2, z: -3.3, r: 0.7 },
    { x: -4.4, z: -1.6, r: 0.5 },
  ];

  for (const b of beds) {
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(b.r, b.r * 0.72, 0.4, 22),
      m.stone,
    );
    bowl.position.set(b.x, 0.2, b.z);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    group.add(bowl);

    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(b.r * 0.9, b.r * 0.9, 0.04, 22),
      m.soil,
    );
    soil.position.set(b.x, 0.39, b.z);
    group.add(soil);

    const bush = makeBush(m, rand, b.r);
    bush.position.set(b.x, 0.39, b.z);
    group.add(bush);
  }
  return group;
}

function makeBush(m: Materials, rand: () => number, radius: number) {
  const g = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.038, 1, 3, 1, true);
  bladeGeo.translate(0, 0.5, 0);
  for (let i = 0; i < 18; i += 1) {
    const a = rand() * Math.PI * 2;
    const lean = 0.18 + rand() * 0.5;
    const h = 0.36 + rand() * 0.58;
    const blade = new THREE.Mesh(
      bladeGeo,
      i % 3 === 0 ? m.foliageDeep : m.foliage,
    );
    blade.position.set(
      Math.cos(a) * radius * 0.18,
      0,
      Math.sin(a) * radius * 0.18,
    );
    blade.rotation.set(Math.cos(a) * lean, a, Math.sin(a) * lean);
    blade.scale.set(1, h, 0.45);
    blade.castShadow = true;
    g.add(blade);
  }
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(radius * 0.36, 1),
    m.foliageDeep,
  );
  core.position.y = 0.22;
  core.scale.y = 0.52;
  core.castShadow = true;
  g.add(core);
  return g;
}

// ────────────────────────────────────────────────────────────
// 建筑主体
// ────────────────────────────────────────────────────────────
export type DomeConstructionState = "empty" | "building" | "built" | "removing";

export interface MarsArchitecture {
  setDomeBuilt(built: boolean, duration?: number): void;
  getConstructionState(): DomeConstructionState;
  restoreStage(stage: 0 | 1 | 2): void;
  isTransitioning(): boolean;
  root: THREE.Group;
  table: THREE.Mesh;
  miniature: THREE.Group;
  setGlassMode(mode: "normal" | "shade", duration?: number): void;
  update(dt: number): void;
  dispose(): void;
}

export function createMarsArchitecture(
  onDim?: (k: number) => void,
): MarsArchitecture {
  const root = new THREE.Group();
  root.name = "architecture";

  const m = makeMaterials();
  // 穹顶壳体/基座/种植/室内灯整体放大 DOME_SCALE，适配教室尺度的舞台；
  // 讨论区（矩形桌+落地灯）保持世界尺度，与教室模板数据一致。
  const domeWrap = new THREE.Group();
  domeWrap.name = "dome-shell-wrap";
  domeWrap.scale.setScalar(DOME_SCALE);
  const dome = buildDome(m);
  domeWrap.add(dome.group);
  // 种植池随台地下沉（地形平整区在穹顶内约 -0.32m）
  const planting = buildPlanting(m);
  planting.position.y = -0.185;
  domeWrap.add(planting);
  root.add(domeWrap);

  const discussion = buildDiscussion(m);
  root.add(discussion.group);
  const miniature = createMarsMiniature(dome);
  root.add(miniature.root);

  // 自动演示、手动操作和定位恢复共用同一帧，沙盘不单独计时。
  let progress = 0;
  function setProgress(value: number) {
    progress = value;
    miniature.syncFrame(dome.setProgress(value));
  }
  setProgress(0);

  // 室内暖光（世界尺度，与人物/桌子同尺度）
  const interiorLights: { light: THREE.PointLight; base: number }[] = [];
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

  let glazing: ReturnType<typeof dome.createGlazing> | undefined;
  const glassState = { k: 0, from: 0, to: 0, t: 1, dur: 2 };

  function applyGlass(k: number, pulse = 0) {
    const alpha = lerp(GLASS_MODES.normal.alpha, GLASS_MODES.shade.alpha, k);
    if (glazing) {
      glazing.layer.visible = k > 0;
      miniature.syncGlass(glazing.layer);
    }
    for (const mat of glazing?.materials ?? []) {
      const uniforms = mat.userData.uniforms as {
        uReveal: { value: number };
        uBaseAlpha: { value: number };
        uTint: { value: THREE.Color };
        uTintK: { value: number };
      };
      uniforms.uReveal.value = k;
      uniforms.uBaseAlpha.value = alpha;
      mat.opacity = Math.min(0.9, alpha);
      uniforms.uTint.value
        .copy(GLASS_MODES.normal.tint)
        .lerp(GLASS_MODES.shade.tint, k);
      uniforms.uTintK.value = k;
    }
    m.frameGlow.emissiveIntensity = EDGE_GLOW_PULSE * pulse + EDGE_GLOW_REST * k;
    for (const { light, base } of interiorLights) {
      light.intensity = base * (1 - 0.35 * k);
    }
    onDim?.(k);
  }
  applyGlass(0, 0);
  let construction: DomeConstructionState = "empty";
  let durationSeconds = 5;

  let disposed = false;
  return {
    root,
    table: discussion.table,
    miniature: miniature.root,
    getConstructionState: () => construction,
    isTransitioning: () => construction === "building" || construction === "removing" || glassState.t < 1,
    // 场控定位或刷新直接落到目标帧，也会终止上个镜头未结束的动画。
    restoreStage(stage) {
      setProgress(stage ? 1 : 0);
      construction = stage ? "built" : "empty";
      if (stage === 2) glazing ??= dome.createGlazing();
      glassState.t = 1;
      glassState.k = stage === 2 ? 1 : 0;
      applyGlass(glassState.k);
    },
    setDomeBuilt(built, duration = built ? 5 : 3.5) {
      if (construction !== (built ? "empty" : "built")) return;
      construction = built ? "building" : "removing";
      durationSeconds = Math.max(0.01, duration);
      if (!built && glazing) {
        glassState.t = 1;
        glassState.k = 0;
        applyGlass(0);
      }
    },
    setGlassMode(mode, duration = 1.5) {
      if (construction !== "built") return;
      if (mode === "shade") glazing ??= dome.createGlazing();
      const target = mode === "shade" ? 1 : 0;
      glassState.from = glassState.k;
      glassState.to = target;
      glassState.t = 0;
      glassState.dur = Math.max(0.01, duration);
    },
    update(dt: number) {
      if (dt > 0 && (construction === "building" || construction === "removing")) {
        const delta = dt / durationSeconds;
        setProgress(clamp(progress + (construction === "building" ? delta : -delta), 0, 1));
        if (progress === 1) construction = "built";
        else if (progress === 0) construction = "empty";
      }
      if (glassState.t < 1) {
        glassState.t = Math.min(1, glassState.t + dt / glassState.dur);
        const e =
          glassState.t < 0.5
            ? 2 * glassState.t * glassState.t
            : 1 - Math.pow(-2 * glassState.t + 2, 2) / 2;
        glassState.k = lerp(glassState.from, glassState.to, e);
        applyGlass(glassState.k, Math.sin(Math.PI * glassState.t));
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
        if (mesh.geometry) geometries.add(mesh.geometry);
        if (mesh.material) {
          for (const mat of Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material]) {
            materials.add(mat);
            for (const value of Object.values(mat))
              if (value instanceof THREE.Texture) textures.add(value);
          }
        }
      });
      geometries.forEach((g) => g.dispose());
      materials.forEach((mat) => mat.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
