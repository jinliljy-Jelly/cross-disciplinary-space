import * as T from "three";
import {
  parseScene,
  type SceneSpec,
  type SceneNode,
  type GeometrySpec,
} from "./spec";
export function makeGeometry(g: GeometrySpec): T.BufferGeometry {
  switch (g.type) {
    case "box":
      return new T.BoxGeometry(...g.size);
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
  }
}
export interface BuiltScene {
  root: T.Group;
  core: T.Group;
  spec: SceneSpec;
  triangles: number;
  meshCount: number;
  warnings: string[];
  dispose: () => void;
}
export function buildScene(input: unknown): BuiltScene {
  const spec = parseScene(input);
  if (spec.materials.length > 31)
    throw Error("材质总数超过32（包含地面材质），请合并材质");
  const root = new T.Group();
  root.name = "composed-environment";
  const core = new T.Group();
  core.name = "composed-core";
  root.add(core);
  const geometries = new Map<string, T.BufferGeometry>();
  const mats = new Map<string, T.MeshStandardMaterial>();
  const extraMaterials: T.Material[] = [];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    root.traverse((o) => {
      if (o instanceof T.Light && o.shadow) o.shadow.dispose();
      if (o instanceof T.InstancedMesh) o.dispose();
    });
    root.removeFromParent();
    for (const g of geometries.values()) g.dispose();
    for (const m of [...mats.values(), ...extraMaterials]) m.dispose();
  }
  try {
    for (const m of spec.materials)
      mats.set(
        m.id,
        new T.MeshStandardMaterial({
          color: m.color,
          roughness: m.roughness,
          metalness: m.metalness,
          emissive: m.emissive,
          side: T.DoubleSide,
        }),
      );
    function geometry(g: GeometrySpec) {
      const key = JSON.stringify(g);
      if (!geometries.has(key)) geometries.set(key, makeGeometry(g));
      return geometries.get(key)!;
    }
    function transform(
      o: T.Object3D,
      t: { position: number[]; rotation: number[]; scale: number[] },
    ) {
      o.position.fromArray(t.position);
      o.rotation.set(
        ...(t.rotation.map(T.MathUtils.degToRad) as [number, number, number]),
      );
      o.scale.fromArray(t.scale);
    }
    function node(n: SceneNode): T.Object3D {
      let o: T.Object3D;
      if (n.kind === "group") {
        o = new T.Group();
        for (const c of n.children) o.add(node(c));
      } else {
        const m = new T.Mesh(geometry(n.geometry), mats.get(n.material)!);
        m.castShadow = true;
        m.receiveShadow = true;
        o = m;
      }
      transform(o, n);
      return o;
    }
    const definitions = new Map(spec.definitions.map((d) => [d.id, d.node]));
    const objects: T.Object3D[] = [];
    let triangles = 2,
      meshCount = 0;
    const protectedBox = new T.Box3(
      new T.Vector3(-4.1, 0.13, -2),
      new T.Vector3(4.1, 3.6, 2.8),
    );
    const [width, depth] = spec.environment.groundSize;
    for (const i of spec.instances) {
      const item = new T.Group();
      item.name = i.id;
      item.add(node(definitions.get(i.definition)!));
      transform(item, i);
      item.updateMatrixWorld(true);
      if (i.role === "core") {
        const b = new T.Box3().setFromObject(item);
        const size = b.getSize(new T.Vector3());
        const holder = new T.Group();
        holder.add(item);
        holder.scale.setScalar(1.5 / Math.max(size.x, size.y, size.z));
        holder.updateMatrixWorld(true);
        const fit = new T.Box3().setFromObject(holder),
          center = fit.getCenter(new T.Vector3());
        holder.position.set(-center.x, 1.2 - fit.min.y, 0.75 - center.z);
        holder.traverse((o) => {
          if ((o as T.Mesh).isMesh) o.userData.generated = true;
        });
        core.add(holder);
      } else {
        const b = new T.Box3().setFromObject(item);
        if (
          b.min.x < -width / 2 ||
          b.max.x > width / 2 ||
          b.min.z < -depth / 2 ||
          b.max.z > depth / 2 ||
          b.min.y < -0.15 ||
          b.max.y > 9
        )
          throw Error("物体 " + i.id + " 超出场景边界");
        if (b.intersectsBox(protectedBox))
          throw Error(
            "物体 " + i.id + " 侵入人物或讨论桌保护区，请放在两侧或背景",
          );
        objects.push(item);
      }
      item.traverse((o) => {
        const m = o as T.Mesh;
        if (m.isMesh) {
          meshCount++;
          triangles +=
            (m.geometry.index?.count || m.geometry.attributes.position.count) /
            3;
        }
      });
    }
    if (triangles > 150000) throw Error("场景超过150000个三角面");
    // Batch matching leaf geometry/material pairs while retaining per-instance matrices.
    const batches = new Map<
      string,
      { geo: T.BufferGeometry; mat: T.Material; matrices: T.Matrix4[] }
    >();
    for (const item of objects) {
      item.updateMatrixWorld(true);
      item.traverse((o) => {
        const m = o as T.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as T.Material;
        const key = m.geometry.uuid + mat.uuid;
        const batch = batches.get(key) || {
          geo: m.geometry,
          mat,
          matrices: [],
        };
        batch.matrices.push(m.matrixWorld.clone());
        batches.set(key, batch);
      });
    }
    for (const batch of batches.values()) {
      const mesh = new T.InstancedMesh(
        batch.geo,
        batch.mat,
        batch.matrices.length,
      );
      batch.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      root.add(mesh);
    }
    const ground = geometry({
      type: "box",
      size: [width, 0.12, depth],
      radius: 0.5,
      topRadius: 0.5,
      height: 1,
      tube: 0.15,
      thetaLength: 180,
    });
    const groundMat = new T.MeshStandardMaterial({
      color: spec.environment.ground,
      roughness: 0.9,
    });
    extraMaterials.push(groundMat);
    const floor = new T.Mesh(ground, groundMat);
    floor.position.y = -0.07;
    floor.receiveShadow = true;
    root.add(floor);
    root.add(
      new T.HemisphereLight(
        0xffffff,
        spec.environment.ground,
        spec.lighting.ambient,
      ),
    );
    const sun = new T.DirectionalLight(
      spec.lighting.sunColor,
      spec.lighting.sunIntensity,
    );
    sun.position.fromArray(spec.lighting.sunPosition);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    Object.assign(sun.shadow.camera, {
      left: -12,
      right: 12,
      top: 12,
      bottom: -12,
    });
    root.add(sun);
    for (const p of spec.lighting.points) {
      const l = new T.PointLight(p.color, p.intensity, p.distance, 2);
      l.position.fromArray(p.position);
      root.add(l);
    }
    return { root, core, spec, triangles, meshCount, warnings: [], dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

/** Resolve positioning only; object designs remain AI-authored. Strict buildScene validates the result. */
export function fitSceneLayout(input: unknown): {
  spec: SceneSpec;
  warnings: string[];
} {
  const spec = parseScene(input);
  const warnings: string[] = [];
  const defs = new Map(spec.definitions.map((d) => [d.id, d.node]));
  const [width, depth] = spec.environment.groundSize;
  const material = new T.MeshBasicMaterial();
  const resources: T.BufferGeometry[] = [];
  function apply(
    o: T.Object3D,
    t: { position: number[]; rotation: number[]; scale: number[] },
  ) {
    o.position.fromArray(t.position);
    o.rotation.set(
      ...(t.rotation.map(T.MathUtils.degToRad) as [number, number, number]),
    );
    o.scale.fromArray(t.scale);
  }
  function make(n: SceneNode): T.Object3D {
    let o: T.Object3D;
    if (n.kind === "group") {
      o = new T.Group();
      n.children.forEach((c) => o.add(make(c)));
    } else {
      const g = makeGeometry(n.geometry);
      resources.push(g);
      o = new T.Mesh(g, material);
    }
    apply(o, n);
    return o;
  }
  const protectedBox = new T.Box3(
    new T.Vector3(-4.1, 0.13, -2),
    new T.Vector3(4.1, 3.6, 2.8),
  );
  try {
    for (const instance of spec.instances) {
      if (instance.role === "core") continue;
      const object = new T.Group();
      object.add(make(defs.get(instance.definition)!));
      apply(object, instance);
      object.updateMatrixWorld(true);
      const bounds = new T.Box3().setFromObject(object);
      const size = bounds.getSize(new T.Vector3());
      if (size.x > width - 0.2 || size.z > depth - 0.2 || size.y > 9)
        throw Error("物体 " + instance.id + " 尺寸过大，请缩小组合物体");
      let dy = bounds.min.y < -0.001 ? -bounds.min.y : 0;
      bounds.translate(new T.Vector3(0, dy, 0));
      let dx =
        bounds.min.x < -width / 2 + 0.05
          ? -width / 2 + 0.05 - bounds.min.x
          : bounds.max.x > width / 2 - 0.05
            ? width / 2 - 0.05 - bounds.max.x
            : 0;
      let dz =
        bounds.min.z < -depth / 2 + 0.05
          ? -depth / 2 + 0.05 - bounds.min.z
          : bounds.max.z > depth / 2 - 0.05
            ? depth / 2 - 0.05 - bounds.max.z
            : 0;
      bounds.translate(new T.Vector3(dx, 0, dz));
      if (bounds.intersectsBox(protectedBox)) {
        const shifts = [
          new T.Vector3(-4.25 - bounds.max.x, 0, 0),
          new T.Vector3(4.25 - bounds.min.x, 0, 0),
          new T.Vector3(0, 0, -2.15 - bounds.max.z),
        ];
        const candidates = shifts
          .filter((v) => {
            const b = bounds.clone().translate(v);
            return (
              b.min.x >= -width / 2 + 0.02 &&
              b.max.x <= width / 2 - 0.02 &&
              b.min.z >= -depth / 2 + 0.02 &&
              b.max.z <= depth / 2 - 0.02 &&
              !b.intersectsBox(protectedBox)
            );
          })
          .sort((a, b) => a.lengthSq() - b.lengthSq());
        if (!candidates.length)
          throw Error(
            "物体 " + instance.id + " 无法在讨论区外容纳，请缩小物体",
          );
        dx += candidates[0].x;
        dz += candidates[0].z;
      }
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 0.01) {
        instance.position = [
          instance.position[0] + dx,
          instance.position[1] + dy,
          instance.position[2] + dz,
        ];
        warnings.push("已调整 " + instance.id + " 的落地或避让位置");
      }
    }
  } finally {
    resources.forEach((g) => g.dispose());
    material.dispose();
  }
  return { spec, warnings };
}
