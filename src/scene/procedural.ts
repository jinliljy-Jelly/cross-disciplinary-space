import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  geometrySchema,
  SceneObjectError,
  type GeometrySpec,
  type SceneSpec,
  type TerrainSpec,
} from "./spec";

export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function cross(a: number[], b: number[], c: number[]) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function validProfile(p: number[][]) {
  if (p.length < 3) throw Error("挤出轮廓至少需要3个点");
  const area = p.reduce(
    (s, a, i) =>
      s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1],
    0,
  );
  if (Math.abs(area) < 0.0001) throw Error("轮廓面积为零");
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.001)
      throw Error("轮廓存在重复点");
    for (let j = i + 1; j < p.length; j++) {
      if (j === i + 1 || (i === 0 && j === p.length - 1)) continue;
      const c = p[j],
        d = p[(j + 1) % p.length];
      const on = (x: number[], y: number[], v: number[]) =>
        Math.abs(cross(x, y, v)) < 1e-8 &&
        v[0] >= Math.min(x[0], y[0]) - 1e-8 &&
        v[0] <= Math.max(x[0], y[0]) + 1e-8 &&
        v[1] >= Math.min(x[1], y[1]) - 1e-8 &&
        v[1] <= Math.max(x[1], y[1]) + 1e-8;
      if (
        (cross(a, b, c) * cross(a, b, d) < 0 &&
          cross(c, d, a) * cross(c, d, b) < 0) ||
        on(a, b, c) ||
        on(a, b, d) ||
        on(c, d, a) ||
        on(c, d, b)
      )
        throw Error("轮廓自相交");
    }
  }
}
export function makeGeometry(input: GeometrySpec | unknown): T.BufferGeometry {
  const g = geometrySchema.parse(input);
  switch (g.type) {
    case "box":
      return new T.BoxGeometry(...g.size);
    case "roundedBox":
      return new RoundedBoxGeometry(
        ...g.size,
        1,
        Math.min(g.bevel, Math.min(...g.size) * 0.45),
      );
    case "sphere":
      return new T.SphereGeometry(
        g.radius,
        12,
        8,
        0,
        Math.PI * 2,
        0,
        T.MathUtils.degToRad(g.thetaLength),
      );
    case "cylinder":
      return new T.CylinderGeometry(g.topRadius, g.radius, g.height, 12);
    case "cone":
      return new T.ConeGeometry(g.radius, g.height, 12);
    case "torus":
      return new T.TorusGeometry(g.radius, g.tube, 6, 12);
    case "capsule":
      return new T.CapsuleGeometry(g.radius, g.height, 4, 8);
    case "plane":
      return new T.PlaneGeometry(g.size[0], g.size[1]);
    case "polyhedron":
      return new T.DodecahedronGeometry(g.radius, 0);
    case "extrude": {
      if (!g.profile) throw Error("挤出缺少轮廓");
      const points = g.profile.map((p) => [...p]);
      if (
        points.length > 3 &&
        points[0].every((v, i) => v === points.at(-1)![i])
      )
        points.pop();
      validProfile(points);
      const shape = new T.Shape(
        points.map((p) => new T.Vector2(...(p as [number, number]))),
      );
      const result = new T.ExtrudeGeometry(shape, {
        depth: g.depth,
        bevelEnabled: false,
        steps: 1,
        curveSegments: 1,
      });
      result.translate(0, 0, -g.depth / 2);
      return result;
    }
    case "lathe": {
      if (
        !g.profile ||
        g.profile.some((p) => p[0] < 0) ||
        !g.profile.some((p) => p[0] > 0)
      )
        throw Error("旋转成型轮廓无效");
      for (let i = 1; i < g.profile.length; i++)
        if (g.profile[i][1] <= g.profile[i - 1][1])
          throw Error("旋转轮廓高度需递增");
      return new T.LatheGeometry(
        g.profile.map((p) => new T.Vector2(...p)),
        12,
      );
    }
    case "tube": {
      if (
        !g.path ||
        g.path.some(
          (p, i) =>
            i > 0 &&
            new T.Vector3(...p).distanceTo(new T.Vector3(...g.path![i - 1])) <
              0.001,
        )
      )
        throw Error("管道路径无效");
      const curve = new T.CatmullRomCurve3(
        g.path.map((p) => new T.Vector3(...p)),
        false,
        "centripetal",
      );
      return new T.TubeGeometry(
        curve,
        Math.min(64, Math.max(8, (g.path.length - 1) * 6)),
        g.radius,
        6,
        false,
      );
    }
    case "rock": {
      const geo = new T.IcosahedronGeometry(g.radius, 1);
      const pos = geo.attributes.position;
      const cache = new Map<string, number>(),
        rng = random(g.seed);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const key = [x, y, z].map((v) => v.toFixed(5)).join(",");
        if (!cache.has(key))
          cache.set(key, 1 + (rng() * 2 - 1) * g.irregularity);
        const f = cache.get(key)!;
        pos.setXYZ(i, x * f, y * f, z * f);
      }
      geo.computeVertexNormals();
      return geo;
    }
  }
}
export function terrainHeight(x: number, z: number, t?: TerrainSpec): number {
  if (!t) return 0;
  // Flat interaction area with a smooth, two-meter transition.
  const outside = Math.max(Math.abs(x) - 4.25, z > 0 ? z - 3.0 : -z - 2.2, 0);
  const k = T.MathUtils.smoothstep(outside, 0, 2);
  let y =
    (Math.sin(x * t.frequency + (t.seed % 97)) *
      Math.cos(z * t.frequency * 0.8) +
      0.4 * Math.sin((x + z) * t.frequency * 1.7)) *
    t.amplitude;
  for (const f of t.features) {
    const r = Math.hypot(x - f.center[0], z - f.center[1]) / f.radius;
    if (r > 1.6) continue;
    y +=
      f.type === "hill"
        ? f.height * Math.exp(-r * r * 3)
        : f.height *
          (0.35 * Math.exp(-Math.pow((r - 0.8) * 5, 2)) -
            0.65 * Math.exp(-r * r * 5));
  }
  return k === 0 ? 0 : y * k;
}
export function makeTerrain(spec: SceneSpec): T.BufferGeometry {
  const [w, d] = spec.environment.groundSize;
  const g = new T.PlaneGeometry(
    w,
    d,
    spec.environment.terrain ? 48 : 1,
    spec.environment.terrain ? 48 : 1,
  );
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++)
    p.setY(i, terrainHeight(p.getX(i), p.getZ(i), spec.environment.terrain));
  g.computeVertexNormals();
  return g;
}
export type ExpandedInstance = SceneSpec["instances"][number];
export function expandInstances(spec: SceneSpec): ExpandedInstance[] {
  const out = spec.instances.map((i) => structuredClone(i));
  const terrain = spec.environment.terrain;
  for (const d of spec.distributions) {
    const rng = random((spec.seed ^ d.seed) >>> 0),
      accepted: T.Vector3[] = [];
    const points = d.path?.map((p) => new T.Vector3(...p));
    const segments =
      points?.slice(1).map((p, i) => p.distanceTo(points[i])) || [];
    const total = segments.reduce((a, b) => a + b, 0);
    if (d.type === "path" && total < 0.001)
      throw new SceneObjectError("distributions", d.id, "分布路径长度为零");
    const tries = d.type === "scatter" ? d.count * 200 : d.count;
    for (
      let attempt = 0;
      attempt < tries && accepted.length < d.count;
      attempt++
    ) {
      let p: T.Vector3;
      const index = accepted.length;
      if (d.type === "array")
        p = new T.Vector3(...d.start).addScaledVector(
          new T.Vector3(...d.step),
          index,
        );
      else if (d.type === "path") {
        let dist = d.count === 1 ? total / 2 : (total * index) / (d.count - 1),
          j = 0;
        while (j < segments.length - 1 && dist > segments[j])
          dist -= segments[j++];
        p = points![j].clone().lerp(points![j + 1], dist / segments[j]);
      } else {
        const a =
          attempt < d.count * 40
            ? d.area!
            : [
                -spec.environment.groundSize[0] / 2 + 1,
                -spec.environment.groundSize[1] / 2 + 1,
                spec.environment.groundSize[0] / 2 - 1,
                spec.environment.groundSize[1] / 2 - 1,
              ];
        p = new T.Vector3(
          a[0] + rng() * (a[2] - a[0]),
          0,
          a[1] + rng() * (a[3] - a[1]),
        );
        if (p.x > -4.4 && p.x < 4.4 && p.z > -2.3 && p.z < 3.1) continue;
        if (accepted.some((v) => v.distanceTo(p) < d.minDistance)) continue;
        if (
          spec.plan?.circulation.some((path) => {
            for (let j = 1; j < path.points.length; j++) {
              const a = new T.Vector3(...path.points[j - 1]),
                b = new T.Vector3(...path.points[j]);
              a.y = b.y = 0;
              if (
                new T.Line3(a, b)
                  .closestPointToPoint(p, true, new T.Vector3())
                  .distanceTo(p) <
                path.width / 2 + d.minDistance
              )
                return true;
            }
            return false;
          })
        )
          continue;
      }
      const scale =
        d.scaleRange[0] + rng() * (d.scaleRange[1] - d.scaleRange[0]);
      accepted.push(p.clone());
      p.y += terrainHeight(p.x, p.z, terrain);
      out.push({
        id: d.id + "-" + index,
        definition: d.definition,
        position: p.toArray() as [number, number, number],
        rotation: [0, (rng() * 2 - 1) * d.rotationJitter, 0],
        scale: [scale, scale, scale],
        role: "environment",
        cutaway: d.cutaway,
      });
    }
    if (accepted.length < d.count)
      throw new SceneObjectError("distributions", d.id, "无法满足数量与间距，请缩减数量或扩大范围");
  }
  const overrides = new Map(spec.layoutOverrides.map((o) => [o.id, o]));
  if (
    overrides.size !== spec.layoutOverrides.length ||
    [...overrides.keys()].some((id) => !out.some((i) => i.id === id))
  )
    throw Error("布局修正引用无效");
  if (new Set(out.map((i) => i.id)).size !== out.length)
    throw Error("展开后的实例标识重复");
  for (const i of out)
    if (overrides.has(i.id)) {
      const o = overrides.get(i.id)!;
      i.position = [...o.position];
      if (o.scale) i.scale = [...o.scale];
    }
  return out;
}
