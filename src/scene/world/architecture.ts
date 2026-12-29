import * as T from "three";
import { DISCUSSION_STAGE_DATA } from "../marsDome/stage";
import type { Architecture } from "../spec";
import { Batch, tau, xyz } from "./batch";
import type { SurfaceLibrary } from "./surfaces";

const sill = 0.72;

// 曲面、杆件和净空检查共用轮廓。低矮穹顶也需在默认机位上方留出余量。
function rise(a: Architecture, normalized: number) {
  if (a.kind === "frame") return a.height;
  const u = T.MathUtils.clamp(Math.abs(normalized), 0, 1);
  let exponent = a.curvature / 2;
  if (a.kind === "dome") {
    const [x, y, z] = DISCUSSION_STAGE_DATA.camera.position;
    const atCamera = (Math.hypot(x, z) + 0.16) / a.radius;
    const minRise = (y + 0.45 - sill) / (a.height - sill);
    exponent = Math.min(exponent, Math.log(minRise) / Math.log(1 - atCamera ** 2));
  }
  return sill + (a.height - sill) * Math.pow(1 - u * u, exponent);
}

export function footprint(a: Architecture, x: number, z: number) {
  return a.kind === "dome" ? Math.hypot(x, z) : Math.max(Math.abs(x), Math.abs(z));
}

export function insideShell(a: Architecture, box: T.Box3) {
  const x = Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) + 0.3;
  const z = Math.max(Math.abs(box.min.z), Math.abs(box.max.z)) + 0.3;
  const r = footprint(a, x, z);
  return r < a.radius && box.max.y + 0.25 < rise(a, (a.kind === "vault" ? x : r) / a.radius);
}

export function buildArchitecture(a: Architecture, surfaces: SurfaceLibrary) {
  const root = new T.Group();
  root.name = "architectural-shell";
  const metal = surfaces.make({ color: a.frame, finish: "metal" });
  const accent = surfaces.make({ color: a.accent, finish: "glow", emissiveIntensity: 1.1 });
  const deck = surfaces.make({ color: a.deck, finish: "tile" });
  const beams = new Batch(new T.BoxGeometry(), metal);
  const trims = new Batch(new T.BoxGeometry(), accent);
  const joints = new Batch(new T.IcosahedronGeometry(1, 0), metal);
  const panes: number[] = [];
  const panel = (p: T.Vector3, q: T.Vector3, r: T.Vector3, s: T.Vector3) => {
    if (a.glazing) for (const v of [p, q, r, r, s, p]) panes.push(v.x, v.y, v.z);
  };
  function anchor(p: T.Vector3, radius = 0.11) {
    joints.place(p, xyz(radius, radius, radius));
  }
  function sillBar(p: T.Vector3, q: T.Vector3) {
    beams.connect(p.clone().setY(sill / 2), q.clone().setY(sill / 2), 0.27, sill);
    trims.connect(p, q, 0.06);
  }
  const { radius: R, height: H, bays } = a;
  const round = a.kind === "dome";
  const floor = new T.Mesh(
    round ? new T.CylinderGeometry(R, R, 0.34, 96) : new T.BoxGeometry(2 * R, 0.34, 2 * R),
    deck,
  );
  floor.position.y = -0.35 / 2;
  floor.receiveShadow = true;
  root.add(floor);
  // 同心导光线与扇区刻度给桌椅和外壳之间提供尺度参照。
  for (const radius of [4.95, 5.15, R - 1.1, R - 0.92]) {
    const ring = new T.Mesh(
      new T.RingGeometry(radius - 0.028, radius + 0.028, 96),
      radius === 5.15 || radius === R - 1.1 ? accent : metal,
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    root.add(ring);
  }
  for (let i = 0; i < bays; i++) {
    const u = (i * tau) / bays;
    const at = (r: number) => xyz(Math.cos(u) * r, 0, Math.sin(u) * r);
    beams.connect(at(5.25), at(R - 1.2), 0.023, 0.023);
  }

  if (round) {
    // 每条纬圈与每根肋共用采样点；封顶玻璃与骨架使用相同三角网格。
    const steps = 18,
      segments = bays * 4;
    const rows = Array.from({ length: steps + 1 }, (_, j) => {
      const u = j === steps ? 0 : Math.cos(((j / steps) * Math.PI) / 2);
      return { r: R * u, y: rise(a, u) };
    });
    const lintel = rows.findIndex((row) => row.y >= 3.2);
    const halfOpening = a.opening * 2;
    const point = (i: number, j: number) => {
      const phi = (i * tau) / segments;
      return xyz(Math.sin(phi) * rows[j].r, rows[j].y, Math.cos(phi) * rows[j].r);
    };
    for (let i = 0; i < segments; i++) {
      const rib = (i + (halfOpening || 2)) % 4 === 0;
      const doorway = Math.min(i, segments - i) < halfOpening;
      const door = Math.min(i, segments - 1 - i) < halfOpening;
      const foot = point(i, 0);
      if (!door) sillBar(foot, point(i + 1, 0));
      if (rib && !doorway) {
        beams.connect(foot.clone().setY(0), foot, 0.28);
        anchor(foot, 0.2);
      }
      for (let j = 0; j < steps; j++) {
        const p = point(i, j),
          q = point(i + 1, j);
        const r = point(i + 1, j + 1),
          s = point(i, j + 1);
        if (rib && (!doorway || j >= lintel)) {
          beams.connect(p, s, j < 6 ? 0.18 : 0.12);
          if (Math.floor(i / 4) % 2 === 0) {
            const inner = (v: T.Vector3) => v.clone().multiplyScalar(0.991);
            trims.connect(inner(p), inner(s), 0.04);
          }
        }
        const gap = door && j < lintel;
        if (!gap && (j === 0 || j === lintel || j % 4 === 2)) {
          beams.connect(p, q, 0.095);
          if (rib) anchor(p, 0.14);
        }
        if (!gap) panel(p, q, r, s);
      }
    }
    anchor(xyz(0, H, 0), 0.35);
  } else {
    // 纵向重复截面。平顶柱梁与拱廊共享基础、纵梁和两端的封板。
    const span = a.kind === "frame" ? 8 : 24;
    const section = (z: number) => {
      const points = [xyz(-R, 0, z)];
      for (let j = 0; j <= span; j++) {
        const u = a.kind === "frame" ? (2 * j) / span - 1 : -Math.cos((Math.PI * j) / span);
        points.push(xyz(u * R, rise(a, u), z));
      }
      points.push(xyz(R, 0, z));
      return points;
    };
    const count = Math.ceil(bays / 2);
    let previous: T.Vector3[] = [];
    for (let i = 0; i <= count; i++) {
      const z = R * ((2 * i) / count - 1);
      const row = section(z);
      row.forEach((p, j) => {
        if (j) beams.connect(row[j - 1], p, 0.18);
        if (j === 1 || j === span + 1) anchor(p, 0.22);
        if (i) {
          if (j > 0 && (j - 1) % 4 === 0) beams.connect(previous[j], p, 0.105);
          if (j === 0 || j === span + 2) sillBar(previous[j].clone().setY(sill), p.clone().setY(sill));
          if (j) panel(previous[j - 1], previous[j], p, row[j - 1]);
        }
        if ((i === 0 || i === count) && j > 0 && j <= span + 1) {
          const ground = p.clone().setY(0);
          if ((j - 1) % 4 === 0 && Math.abs(p.x) > 0.1) beams.connect(ground, p, 0.15);
          if (j > 1) {
            const q = row[j - 1];
            if (i === count && Math.abs(j - 1.5 - span / 2) < a.opening) return;
            panel(q, p, ground, q.clone().setY(0));
            sillBar(p.clone().setY(sill), q.clone().setY(sill));
          }
        }
      });
      previous = row;
    }
  }
  beams.addTo(root, true);
  trims.addTo(root);
  joints.addTo(root, true);
  if (panes.length) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(panes, 3));
    geometry.computeVertexNormals();
    const glass = new T.Mesh(
      geometry,
      surfaces.make({ color: a.glass, finish: "glass", opacity: a.opacity }),
    );
    glass.renderOrder = 2;
    root.add(glass);
  }
  return root;
}
