import * as T from "three";
import { terrainHeight } from "../procedural";
import type { SceneSpec } from "../spec";
import { fbm2, mulberry32, ridged2, smoothstep } from "../marsDome/noise";
import type { SurfaceLibrary } from "./surfaces";
import { Batch, tau, xyz, up } from "./batch";
import { footprint } from "./architecture";

export function worldHeight(spec: SceneSpec, x: number, z: number) {
  const world = spec.plan!.world!;
  const shell = spec.plan!.architecture;
  const distance = Math.hypot(x, z);
  const edge = shell ? footprint(shell, x, z) - shell.radius : distance - 23;
  const pad = shell ? -0.13 : terrainHeight(x, z, spec.environment.terrain) - 0.01;
  if (edge <= 0) return pad;
  const seed = spec.seed % 1024;
  // 海底站外留一圈等高浅台，供相连的实验舱和管廊共用地基。
  const seabed = world.landscape === "seabed";
  const undulation = seabed ? smoothstep(35, 46, distance) : 1;
  const local =
    (seabed ? -2.8 : -0.45) +
    undulation * world.relief * (fbm2(x * 0.075 + seed, z * 0.075, 3) - 0.5) * 5;
  const ridgeR = Math.min(world.radius * 0.45, 150);
  const ridge = smoothstep(46, ridgeR, distance);
  const hills = ridged2((x / ridgeR) * 1.9 + seed, (z / ridgeR) * 1.9, 4);
  const height = local + ridge * world.relief * distance * (0.04 + hills * 0.36);
  return T.MathUtils.lerp(pad, height, smoothstep(0, 9, edge));
}

// 极坐标网格在舱边和近景密集，远山逐渐稀疏。环首尾共享索引和法线。
function groundGeometry(spec: SceneSpec, high: boolean) {
  const world = spec.plan!.world!;
  const seed = spec.seed % 1024;
  const angular = high ? 144 : 96,
    radial = high ? 92 : 64;
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const base = new T.Color(spec.environment.ground);
  const [width, depth] = spec.environment.groundSize;
  const dark = base.clone().multiplyScalar(0.52);
  const light = base.clone().multiplyScalar(1.6);
  const color = new T.Color();
  const vertex = (x: number, z: number) => {
    const y = worldHeight(spec, x, z);
    if (Math.abs(x) <= width / 2 && Math.abs(z) <= depth / 2 && (y < -3.5 || y > 9))
      throw Error("近景地形高度超出边界");
    positions.push(x, y, z);
    const noise = fbm2(seed + x * 0.18, z * 0.18, 3);
    color.copy(dark).lerp(light, noise);
    colors.push(color.r, color.g, color.b);
    uvs.push(x / 7, z / 7);
  };
  vertex(0, 0);
  for (let i = 1; i <= radial; i++) {
    const k = i / radial;
    const radius = k <= 0.6 ? k * 60 : 36 * Math.pow(world.radius / 36, (k - 0.6) / 0.4);
    for (let j = 0; j < angular; j++) {
      const t = (j * tau) / angular;
      vertex(radius * Math.cos(t), radius * Math.sin(t));
      const a = 1 + (i - 1) * angular + j;
      const b = 1 + (i - 1) * angular + ((j + 1) % angular);
      if (i === 1) indices.push(0, b, a);
      else indices.push(a - angular, b, a, a - angular, b - angular, b);
    }
  }
  const g = new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

export function buildLandscape(spec: SceneSpec, surfaces: SurfaceLibrary, high: boolean) {
  const world = spec.plan!.world!;
  const root = new T.Group();
  root.name = "landscape";
  const terrainMat = surfaces.make({ color: "#ffffff", finish: "natural", roughness: 0.92 });
  terrainMat.vertexColors = true;
  const terrain = new T.Mesh(groundGeometry(spec, high), terrainMat);
  terrain.receiveShadow = true;
  root.add(terrain);
  const rand = mulberry32(spec.seed ^ 902);
  const water = world.landscape === "seabed";
  const shell = spec.plan!.architecture;
  const edge = shell ? shell.radius * (shell.kind === "dome" ? 1 : Math.SQRT2) : 18;
  const outside = Math.max(21, edge + 3.2);
  const facilities = spec.instances.filter((i) => i.exterior);
  const nearFacility = (p: T.Vector3) =>
    facilities.some(({ position: [x, , z] }) => (p.x - x) ** 2 + (p.z - z) ** 2 < 36);
  const material = surfaces.make({ color: spec.environment.ground, finish: "stone" });
  const rocks = new Batch(new T.IcosahedronGeometry(1, 0), material);
  const origin = (r: number, a: number) => {
    const x = r * Math.sin(a),
      z = r * Math.cos(a);
    return xyz(x, worldHeight(spec, x, z), z);
  };
  // 方形建筑按对角线让出空间，外部设施附近不堆放装饰物。
  for (let i = 0; i < 170; i++) {
    const a = rand() * tau,
      distance = outside + rand() * 65;
    const p = origin(distance, a);
    if (nearFacility(p)) continue;
    const s = (0.55 + rand() * 1.65) * (distance > 62 ? 3 : 1);
    rocks.place(
      p,
      xyz(s * 1.4, s * (0.3 + rand() * 0.45), s),
      new T.Quaternion().setFromAxisAngle(up, a),
    );
  }
  rocks.addTo(root);
  if (world.landscape === "grove" || world.landscape === "city") {
    const city = world.landscape === "city";
    const color = spec.plan!.palette[0];
    const trunks = new Batch(new T.BoxGeometry(), material);
    const caps = new Batch(
      city ? new T.BoxGeometry() : new T.ConeGeometry(1, 1, 7),
      surfaces.make({ color, finish: city ? "metal" : "natural" }),
    );
    for (let i = 0; i < 130; i++) {
      const p = origin(68 + rand() * Math.min(160, world.radius - 70), rand() * tau);
      const h = city ? 6 + rand() * 30 : 6 + rand() * 10;
      const w = city ? 3 + rand() * 6 : 0.48;
      trunks.place(p.clone().add(xyz(0, h * 0.45, 0)), xyz(w, h * 1.2, w));
      caps.place(
        p.add(xyz(0, h * 0.9, 0)),
        city ? xyz(w * 1.06, h * 0.16, w * 1.06) : xyz(h * 0.24, h, h * 0.24),
      );
    }
    trunks.addTo(root);
    caps.addTo(root);
  }
  const swimmers: T.Group[] = [];
  if (water) {
    const corals = ["#ff846f", "#c681b6", "#29bdb4"].map(
      (color) =>
        new Batch(new T.CylinderGeometry(0.26, 0.5, 1, 5), surfaces.make({ color, roughness: 0.9 })),
    );
    const kelp = new Batch(new T.ConeGeometry(0.5, 1, 4), surfaces.make({ color: "#298780" }));
    for (let i = 0; i < 44; i++) {
      const p = origin(outside + rand() * 14, rand() * tau),
        coral = corals[i % 3];
      if (nearFacility(p)) continue;
      const s = 0.55 + rand() * 1.85;
      const middle = p.clone().add(xyz(0, s, 0));
      coral.connect(p.clone().add(xyz(0, -0.4, 0)), middle, s * 0.19);
      for (let j = 0; j < 5; j++) {
        const angle = j * 2.4;
        const end = middle
          .clone()
          .add(xyz(Math.cos(angle) * s * 0.6, rand() * s * 0.75, Math.sin(angle) * s * 0.6));
        coral.connect(middle.clone().lerp(p, rand() * 0.5), end, s * 0.135);
        coral.connect(end, end.clone().add(xyz(0, s * 0.35, 0)), s * 0.08);
        kelp.place(
          p.clone().add(xyz(Math.cos(angle), s * 0.5 - 0.2, Math.sin(angle))),
          xyz(0.23, s * 1.4, 0.18),
          new T.Quaternion().setFromAxisAngle(xyz(0, 0, 1), rand() * 0.6 - 0.3),
        );
      }
    }
    corals.forEach((b) => b.addTo(root));
    kelp.addTo(root);
    const bell = new T.SphereGeometry(1, 16, 8, 0, tau, 0, 1.72);
    const skin = surfaces.make({ color: "#87e9ff", finish: "glass", opacity: 0.56 });
    skin.emissive.set("#23779e");
    const glow = surfaces.make({ color: "#9dfbff", finish: "glow", emissiveIntensity: 0.8 });
    const halo = new T.TorusGeometry(0.985, 0.026, 5, 24);
    const thread = new T.TubeGeometry(
      new T.CatmullRomCurve3([
        xyz(0, 0, 0),
        xyz(0.13, -0.48, 0.12),
        xyz(-0.17, -1.2, 0.07),
        xyz(0.17, -1.85, -0.24),
      ]),
      12,
      0.022,
      4,
      false,
    );
    for (let i = 0; i < 9; i++) {
      const jelly = new T.Group();
      const r = outside + rand() * 13;
      const angle = i < 3 ? Math.PI + (i - 1) * 0.38 : (i * tau) / 7;
      jelly.position.set(r * Math.sin(angle), 3.1 + rand() * 4, r * Math.cos(angle));
      jelly.scale.setScalar(0.44 + rand() * 0.63);
      const cap = new T.Mesh(bell, skin);
      cap.scale.y = 0.78;
      const rim = new T.Mesh(halo, glow);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = -0.105;
      jelly.add(cap, rim);
      for (let j = 0; j < 5; j++) {
        const leg = new T.Mesh(thread, glow);
        leg.position.set(0.57 * Math.sin((j * tau) / 5), 0, 0.57 * Math.cos((j * tau) / 5));
        leg.rotation.y = j;
        leg.scale.y = 0.72 + rand() * 0.65;
        jelly.add(leg);
      }
      jelly.userData.restY = jelly.position.y;
      swimmers.push(jelly);
      root.add(jelly);
    }
  }
  return {
    root,
    update(time: number) {
      swimmers.forEach((j, i) => {
        j.position.y = j.userData.restY + 0.4 * Math.sin(time * 0.54 + i * 1.7);
        j.rotation.z = 0.14 * Math.sin(time * 0.35 + i);
      });
    },
    reduce() {
      if (!high) return;
      terrain.geometry.dispose();
      terrain.geometry = groundGeometry(spec, false);
      high = false;
    },
  };
}
