// 火星环境模块（移植自 references/lunar-studio/src/environment.js）。
// 包含：程序化地形、远景山带、天空穹顶、太阳与大气、散石、耐旱植被、
// PMREM 环境反射、远景构筑物与沙尘微动态；全部几何与贴图均由代码生成。
import * as THREE from "three";
import {
  mulberry32,
  fbm2,
  ridged2,
  clamp,
  lerp,
  smoothstep,
} from "./noise";
import { createRegolithDetail } from "./textures";

export const PLANET_PRESETS = {
  mars: {
    key: "mars",
    label: "火星 · Elysium Planitia",
    sunColor: 0xffd9a8,
    sunIntensity: 4.0,
    sunElevation: 15.0,
    sunAzimuth: 42,
    skyZenith: 0x937c88,
    skyHorizon: 0xf4c79c,
    skyGround: 0xc08a68,
    fogColor: 0xdfb493,
    fogDensity: 0.00055,
    hemiSky: 0xf3cdb2,
    hemiGround: 0x8a5a44,
    hemiIntensity: 0.72,
    ambientColor: 0x8a624c,
    ambientIntensity: 0.3,
    shadowRadius: 4.5,
    shadowBlurSamples: 12,
    regolith: { sand: "#a96846", dust: "#c98c63", grit: "#734330" },
    ridgeNear: "#ab6f53",
    ridgeFar: "#c39a84",
    rockColor: "#5f3928",
    groundBase: "#8d5335",
    exposure: 1.0,
  },
} as const;

type MarsPreset = (typeof PLANET_PRESETS)["mars"];

export const PAD_RADIUS = 16;
export const DOME_RING = { rBase: 15.4, rSkirt: 19.6 };

// ────────────────────────────────────────────────────────────
// 高度场
// ────────────────────────────────────────────────────────────
export function makeHeightField() {
  const so = 12.3;
  const relief = 1.0;

  function near(x: number, z: number) {
    const r = Math.hypot(x, z);
    const duneRidge = ridged2(x * 0.014 + so, z * 0.014 + 3, 3);
    const dune = (duneRidge - 0.5) * 11.0 * relief;
    const swell = (fbm2(x * 0.052 + 8.2, z * 0.052 + 3.4, 3) - 0.5) * 2.6 * relief;
    const fine = (fbm2(x * 0.22 + 2.1, z * 0.22 + 6.6, 3) - 0.5) * 0.32 * relief;
    const groove = ridged2(x * 0.028 + 21, z * 0.075 + 5, 3);
    const cut = Math.pow(clamp(1 - groove, 0, 1), 2.2) * 2.1 * relief;
    const terraceN = fbm2(x * 0.017 + 31, z * 0.017 + 12, 3);
    const terrace = Math.round(terraceN * 4) / 4;
    const ledge = (terraceN - terrace) * 3.4 * relief;

    const h = dune + swell + fine - cut + ledge;

    // 建筑台地：内圈平整并整体低于室内石盘顶面（缩放后 -0.01m），
    // 避免地形网格在穹顶内穿出地面；外缘缓坡下沉与地貌咬合
    const padK = smoothstep(PAD_RADIUS - 3.5, PAD_RADIUS + 15, r);
    const apron = (fbm2(x * 0.6, z * 0.6, 2) - 0.5) * 0.04 - 0.035;
    const outer = h - Math.max(0, r - PAD_RADIUS) * 0.05;
    return lerp(apron, outer, padK);
  }

  function far(x: number, z: number) {
    const r = Math.hypot(x, z);
    const belt = smoothstep(200, 620, r);
    if (belt <= 0) return 0;
    const hills = (fbm2(x * 0.0095 + 2.5, z * 0.0095 + 6.5, 4) - 0.5) * 5 * relief;
    const mesa =
      Math.pow(clamp(ridged2(x * 0.0044 + 5, z * 0.0044 + 11, 4), 0, 1), 1.6) *
      16 *
      relief;
    const peak =
      Math.pow(
        clamp(1 - Math.abs(fbm2(x * 0.0019 + 17, z * 0.0019 + 3, 4) * 2 - 1), 0, 1),
        2.2,
      ) *
      46 *
      relief;
    const detail = (fbm2(x * 0.03 + 9, z * 0.03 + 1, 3) - 0.5) * 1.6 * relief;
    return (hills + mesa + peak + detail) * belt;
  }

  function sample(x: number, z: number) {
    const r = Math.hypot(x, z);
    const nearFade = 1 - smoothstep(60, 170, r);
    return near(x, z) * nearFade + far(x, z);
  }

  return { near, far, sample };
}

type HeightAt = ReturnType<typeof makeHeightField>;

// ────────────────────────────────────────────────────────────
// 地形：单一极坐标网格（中心密、外围疏），无接缝
// ────────────────────────────────────────────────────────────
function buildGround(heightAt: HeightAt, preset: MarsPreset) {
  const RADIAL = 200;
  const RINGS = 130;
  const R_MAX = 1100;
  const R_MIN = 0.6;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cLow = new THREE.Color("#8a5237");
  const cMid = new THREE.Color(preset.regolith.sand);
  const cHigh = new THREE.Color(preset.regolith.dust);
  const cFar = new THREE.Color(preset.ridgeFar);
  const cFog = new THREE.Color(preset.fogColor);
  const tmp = new THREE.Color();

  const radii: number[] = [];
  for (let i = 0; i <= RINGS; i += 1) {
    const t = i / RINGS;
    radii.push(R_MIN + (R_MAX - R_MIN) * Math.pow(t, 3.1));
  }

  for (let i = 0; i <= RINGS; i += 1) {
    const r = radii[i];
    for (let j = 0; j <= RADIAL; j += 1) {
      const a = (j / RADIAL) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = heightAt.sample(x, z);
      positions.push(x, y, z);
      uvs.push(x / 3.2, z / 3.2);

      const reliefT = clamp((y + 1.4) / 4.2, 0, 1);
      tmp
        .copy(cLow)
        .lerp(cMid, smoothstep(0.0, 0.5, reliefT))
        .lerp(cHigh, smoothstep(0.58, 1, reliefT));

      const farK = smoothstep(150, 900, r);
      tmp.lerp(cFar, farK * 0.55).lerp(cFog, farK * farK * 0.55);

      const grain = 0.9 + fbm2(x * 0.35, z * 0.35, 2) * 0.22;
      colors.push(tmp.r * grain, tmp.g * grain * 0.995, tmp.b * grain * 0.99);
    }
  }

  for (let i = 0; i < RINGS; i += 1) {
    for (let j = 0; j < RADIAL; j += 1) {
      const a = i * (RADIAL + 1) + j;
      const b = a + 1;
      const c = a + (RADIAL + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const map = createRegolithDetail(1024);
  map.repeat.set(1, 1);
  const material = new THREE.MeshStandardMaterial({
    map,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    color: 0xffffff,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "ground";
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

// ────────────────────────────────────────────────────────────
// 远景山带：独立环形网格，避免与近景地形共享采样造成的轮廓破碎
// ────────────────────────────────────────────────────────────
function buildFarRidge(heightAt: HeightAt, preset: MarsPreset) {
  const RINGS = 26;
  const RADIAL = 190;
  const R_START = 340;
  const R_END = 1900;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cNear = new THREE.Color(preset.ridgeNear);
  const cFar = new THREE.Color(preset.ridgeFar);
  const cFog = new THREE.Color(preset.fogColor);
  const tmp = new THREE.Color();

  for (let i = 0; i <= RINGS; i += 1) {
    const t = i / RINGS;
    const r = R_START + (R_END - R_START) * Math.pow(t, 1.6);
    for (let j = 0; j <= RADIAL; j += 1) {
      const a = (j / RADIAL) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions.push(x, heightAt.far(x, z) - 6, z);

      const k = smoothstep(R_START, R_END * 0.85, r);
      tmp
        .copy(cNear)
        .lerp(cFar, smoothstep(0.05, 0.6, k))
        .lerp(cFog, smoothstep(0.5, 1, k) * 0.9);
      const shade = 0.9 + fbm2(x * 0.012, z * 0.012, 2) * 0.2;
      colors.push(tmp.r * shade, tmp.g * shade, tmp.b * shade);
    }
  }

  for (let i = 0; i < RINGS; i += 1) {
    for (let j = 0; j < RADIAL; j += 1) {
      const a = i * (RADIAL + 1) + j;
      const b = a + 1;
      const c = a + (RADIAL + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
  );
  mesh.name = "far-ridge";
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return mesh;
}

// ────────────────────────────────────────────────────────────
// 散石
// ────────────────────────────────────────────────────────────
function buildRocks(heightAt: HeightAt, preset: MarsPreset) {
  const group = new THREE.Group();
  group.name = "rocks";
  const rand = mulberry32(5521);
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    const n1 = fbm2(v.x * 2.4 + 3, v.z * 2.4 + 7, 3);
    const n2 = fbm2(v.x * 5.6 + 11, v.y * 5.6, 2);
    v.multiplyScalar(0.58 + n1 * 0.55 + n2 * 0.13);
    v.y *= 0.66;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: preset.rockColor,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
  });

  const hero = [
    { x: -10.4, z: 15.8, s: 2.05, rot: 0.6, sy: 0.6 },
    { x: -12.9, z: 12.6, s: 1.18, rot: 2.4, sy: 0.62 },
    { x: -8.6, z: 18.9, s: 0.82, rot: 4.1, sy: 0.5 },
    { x: -14.8, z: 17.2, s: 0.55, rot: 1.1, sy: 0.55 },
    { x: 12.9, z: 15.2, s: 1.32, rot: 1.4, sy: 0.58 },
    { x: 15.6, z: 11.8, s: 0.78, rot: 3.2, sy: 0.6 },
    { x: 7.6, z: 17.6, s: 0.42, rot: 0.2, sy: 0.55 },
  ];

  const scattered: typeof hero = [];
  for (let i = 0; i < 300; i += 1) {
    const angle = rand() * Math.PI * 2;
    const r = DOME_RING.rSkirt + 1.5 + Math.pow(rand(), 0.45) * 100;
    const x = Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    const s = 0.09 + Math.pow(rand(), 2.8) * 1.6;
    scattered.push({
      x,
      z,
      s,
      rot: rand() * Math.PI * 2,
      sy: 0.5 + rand() * 0.28,
    });
  }

  const skirt: typeof hero = [];
  {
    let guard = 0;
    while (skirt.length < 110 && guard < 3000) {
      guard += 1;
      const a = rand() * Math.PI * 2;
      const r =
        DOME_RING.rBase + 0.15 + rand() * (DOME_RING.rSkirt - DOME_RING.rBase - 0.15);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.05 + Math.pow(rand(), 2.2) * 0.4;
      skirt.push({
        x,
        z,
        s,
        rot: rand() * Math.PI * 2,
        sy: 0.45 + rand() * 0.3,
      });
    }
  }

  const all = [...hero, ...scattered, ...skirt];
  const mesh = new THREE.InstancedMesh(geo, mat, all.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  all.forEach((pl, i) => {
    const y = heightAt.sample(pl.x, pl.z);
    pos.set(pl.x, y + pl.s * pl.sy * 0.16, pl.z);
    q.setFromEuler(
      new THREE.Euler((rand() - 0.5) * 0.18, pl.rot, (rand() - 0.5) * 0.18),
    );
    sc.set(
      pl.s * (0.92 + rand() * 0.38),
      pl.s * pl.sy,
      pl.s * (0.92 + rand() * 0.38),
    );
    m.compose(pos, q, sc);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  return group;
}

// ────────────────────────────────────────────────────────────
// 耐旱植被
// ────────────────────────────────────────────────────────────
function buildVegetation(heightAt: HeightAt) {
  const group = new THREE.Group();
  group.name = "vegetation";
  const rand = mulberry32(3391);

  const bladeGeo = new THREE.ConeGeometry(0.02, 0.36, 3, 1, true);
  bladeGeo.translate(0, 0.18, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x8d7f4a,
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  const clusters: { x: number; z: number }[] = [];
  for (let i = 0; i < 54; i += 1) {
    const angle = rand() * Math.PI * 2;
    const r = PAD_RADIUS + 2 + Math.pow(rand(), 0.65) * 52;
    clusters.push({ x: Math.sin(angle) * r, z: Math.cos(angle) * r });
  }
  clusters.push(
    { x: -9.6, z: 17.6 },
    { x: 13.8, z: 14.2 },
    { x: -15.6, z: 14.4 },
  );

  const per = 8;
  const mesh = new THREE.InstancedMesh(bladeGeo, mat, clusters.length * per);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let idx = 0;
  for (const c of clusters) {
    const baseY = heightAt.sample(c.x, c.z);
    for (let b = 0; b < per; b += 1) {
      const a = rand() * Math.PI * 2;
      const rad = rand() * 0.32;
      const h = 0.6 + rand() * 1.1;
      e.set((rand() - 0.5) * 0.6, a, (rand() - 0.5) * 0.6);
      q.setFromEuler(e);
      m.compose(
        new THREE.Vector3(
          c.x + Math.cos(a) * rad,
          baseY + 0.04,
          c.z + Math.sin(a) * rad,
        ),
        q,
        new THREE.Vector3(1, h, 1),
      );
      mesh.setMatrixAt(idx, m);
      idx += 1;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  return group;
}

// ────────────────────────────────────────────────────────────
// 远景构筑物
// ────────────────────────────────────────────────────────────
function buildDistantStructures(heightAt: HeightAt) {
  const group = new THREE.Group();
  group.name = "distant-structures";

  const white = new THREE.MeshStandardMaterial({
    color: "#d3cabb",
    roughness: 0.6,
    metalness: 0.05,
  });
  const glassy = new THREE.MeshPhysicalMaterial({
    color: "#dceef2",
    roughness: 0.12,
    metalness: 0,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: "#2b3440",
    roughness: 0.3,
    metalness: 0.5,
  });

  // 1. 次级穹顶
  const dX = -58;
  const dZ = -30;
  const dY = heightAt.sample(dX, dZ);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(8.2, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
    glassy,
  );
  dome.position.set(dX, dY + 0.6, dZ);
  group.add(dome);
  const domeBase = new THREE.Mesh(
    new THREE.CylinderGeometry(8.4, 8.7, 1.4, 28),
    white,
  );
  domeBase.position.set(dX, dY + 0.2, dZ);
  group.add(domeBase);
  for (let i = 0; i < 10; i += 1) {
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(8.2, 0.05, 4, 20, Math.PI),
      white,
    );
    rib.position.set(dX, dY + 0.6, dZ);
    rib.rotation.set(0, (i / 10) * Math.PI, 0);
    group.add(rib);
  }

  // 2. 太阳能阵列
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 6; col += 1) {
      const x = 46 + col * 4.6 + row * 1.4;
      const z = 44 + row * 7.2;
      const y = heightAt.sample(x, z);
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 0.06, 2.3),
        solarMat,
      );
      panel.position.set(x, y + 0.85, z);
      panel.rotation.x = -0.45;
      group.add(panel);
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6),
        white,
      );
      leg.position.set(x, y + 0.42, z);
      group.add(leg);
    }
  }

  // 3. 通信塔
  const mX = -88;
  const mZ = 26;
  const mY = heightAt.sample(mX, mZ);
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.42, 24, 7),
    white,
  );
  mast.position.set(mX, mY + 12, mZ);
  group.add(mast);
  for (let i = 0; i < 3; i += 1) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4 - i * 0.55, 0.07, 4, 10),
      white,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(mX, mY + 11 + i * 4.4, mZ);
    group.add(ring);
  }

  // 4. 远处巡道车轨（极简双线）
  const trackMat = new THREE.MeshStandardMaterial({
    color: "#7b6353",
    roughness: 0.9,
  });
  for (let i = 0; i < 2; i += 1) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(150, 0.06, 0.12),
      trackMat,
    );
    rail.position.set(20, heightAt.sample(20, -34) + 0.1, -34 + i * 1.5);
    rail.rotation.y = -0.35;
    group.add(rail);
  }

  group.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  return group;
}

// ────────────────────────────────────────────────────────────
// 天空
// ────────────────────────────────────────────────────────────
function buildSky(preset: MarsPreset) {
  const uniforms = {
    uZenith: { value: new THREE.Color(preset.skyZenith) },
    uHorizon: { value: new THREE.Color(preset.skyHorizon) },
    uGround: { value: new THREE.Color(preset.skyGround) },
    uSunColor: { value: new THREE.Color(preset.sunColor) },
    uSunDir: { value: new THREE.Vector3(0.3, 0.25, 0.9).normalize() },
    uAtmosphere: { value: 1.0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uAtmosphere;
      varying vec3 vWorld;

      void main() {
        vec3 dir = normalize(vWorld);
        float h = dir.y;

        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.46));
        col = mix(uGround, col, smoothstep(-0.15, 0.05, h));

        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmt, 5.0) * 0.26 * uAtmosphere;
        col += uSunColor * pow(sunAmt, 110.0) * 0.8 * uAtmosphere;

        float disc = smoothstep(0.99945, 0.99978, sunAmt);
        col = mix(col, uSunColor * 2.0, disc);

        float haze = exp(-max(h, 0.0) * 10.0);
        col = mix(col, uHorizon * 1.04, haze * 0.4);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 32), material);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return { mesh, uniforms };
}

// ────────────────────────────────────────────────────────────
// 环境主体
// ────────────────────────────────────────────────────────────
export interface MarsEnvironment {
  root: THREE.Group;
  preset: MarsPreset;
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  heightAt: HeightAt;
  setGlassDim(k: number): void;
  update(dt: number, elapsed: number): void;
  applyAtmosphere(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

export function createMarsEnvironment(
  renderer: THREE.WebGLRenderer,
): MarsEnvironment {
  const preset = PLANET_PRESETS.mars;
  const heightAt = makeHeightField();

  const root = new THREE.Group();
  root.name = "environment";
  const boundScenes = new Set<THREE.Scene>();

  const sky = buildSky(preset);
  root.add(sky.mesh);

  const sunDir = new THREE.Vector3();
  const az = THREE.MathUtils.degToRad(preset.sunAzimuth);
  const el = THREE.MathUtils.degToRad(preset.sunElevation);
  sunDir
    .set(
      Math.sin(az) * Math.cos(el),
      Math.sin(el),
      Math.cos(az) * Math.cos(el),
    )
    .normalize();
  sky.uniforms.uSunDir.value.copy(sunDir);

  // 环境反射：用天空烘一张 PMREM，玻璃与金属才有正确的反射
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.mesh.geometry, sky.mesh.material);
  envScene.add(envSky);
  const envGroundGeo = new THREE.SphereGeometry(
    2100,
    24,
    12,
    0,
    Math.PI * 2,
    Math.PI * 0.5,
    Math.PI * 0.5,
  );
  const envGroundMat = new THREE.MeshBasicMaterial({
    color: preset.groundBase,
    side: THREE.BackSide,
  });
  const envGround = new THREE.Mesh(envGroundGeo, envGroundMat);
  envScene.add(envGround);
  const envRT = pmrem.fromScene(envScene, 0, 1, 4000);
  pmrem.dispose();
  // 参考实现对临时地面资源未做释放；这里统一回收
  envScene.remove(envSky);
  envScene.remove(envGround);
  envGroundGeo.dispose();
  envGroundMat.dispose();

  // 光照
  const sun = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
  sun.position.copy(sunDir).multiplyScalar(140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // 柔和阴影：VSM 模糊阴影边缘（配合 Room 中该预设使用 VSMShadowMap）
  sun.shadow.radius = preset.shadowRadius;
  sun.shadow.blurSamples = preset.shadowBlurSamples;
  sun.shadow.camera.near = 60;
  sun.shadow.camera.far = 280;
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.04;
  sun.target.position.set(0, 1.2, 0);
  root.add(sun);
  root.add(sun.target);

  const hemi = new THREE.HemisphereLight(
    preset.hemiSky,
    preset.hemiGround,
    preset.hemiIntensity,
  );
  root.add(hemi);
  const ambient = new THREE.AmbientLight(
    preset.ambientColor,
    preset.ambientIntensity,
  );
  root.add(ambient);
  const baseEnvIntensity = 0.5;

  let dimK = 0;
  let dimTarget = 0;

  const bounce = new THREE.DirectionalLight(preset.skyHorizon, 0.34);
  bounce.position.set(-sunDir.x * 50, 10, -sunDir.z * 50);
  root.add(bounce);

  root.add(buildGround(heightAt, preset));
  root.add(buildFarRidge(heightAt, preset));
  root.add(buildRocks(heightAt, preset));
  root.add(buildVegetation(heightAt));
  root.add(buildDistantStructures(heightAt));

  // 空气中的悬浮尘埃
  const dustCount = 260;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  const rand = mulberry32(7717);
  for (let i = 0; i < dustCount; i += 1) {
    dustPos[i * 3] = (rand() - 0.5) * 46;
    dustPos[i * 3 + 1] = rand() * 7 + 0.2;
    dustPos[i * 3 + 2] = (rand() - 0.5) * 46;
    dustSeed[i] = rand() * 100;
  }
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xffdcb8,
      size: 0.05,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  dust.frustumCulled = false;
  root.add(dust);

  return {
    root,
    preset,
    sun,
    sunDir,
    heightAt,
    setGlassDim(k: number) {
      dimTarget = clamp(k, 0, 1);
    },
    update(dt: number, elapsed: number) {
      if (Math.abs(dimK - dimTarget) > 1e-4) {
        dimK += (dimTarget - dimK) * (1 - Math.exp(-dt * 3));
        sun.intensity = preset.sunIntensity * (1 - dimK * 0.05);
        hemi.intensity = preset.hemiIntensity * (1 - dimK * 0.55);
        ambient.intensity = preset.ambientIntensity * (1 - dimK * 0.4);
        for (const scene of boundScenes)
          scene.environmentIntensity = baseEnvIntensity * (1 - dimK * 0.4);
      }

      const pos = dustGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < dustCount; i += 1) {
        const s = dustSeed[i];
        pos.array[i * 3] += dt * (0.1 + Math.sin(elapsed * 0.3 + s) * 0.035);
        pos.array[i * 3 + 1] += Math.sin(elapsed * 0.45 + s) * dt * 0.03;
        if (pos.array[i * 3] > 23) pos.array[i * 3] = -23;
      }
      pos.needsUpdate = true;
    },
    applyAtmosphere(scene: THREE.Scene, targetRenderer: THREE.WebGLRenderer) {
      boundScenes.add(scene);
      scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
      scene.background = new THREE.Color(preset.fogColor);
      scene.environment = envRT.texture;
      scene.environmentIntensity = baseEnvIntensity * (1 - dimK * 0.4);
      targetRenderer.toneMappingExposure = preset.exposure;
    },
    dispose() {
      root.removeFromParent();
      for (const scene of boundScenes) {
        if (scene.environment === envRT.texture) scene.environment = null;
      }
      boundScenes.clear();
      envRT.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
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
        const light = o as THREE.DirectionalLight;
        if (light.isLight) (light.shadow as unknown as { dispose?: () => void })?.dispose?.();
      });
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
