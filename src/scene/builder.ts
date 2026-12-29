import * as T from "three";
import { parseScene, SceneObjectError, type SceneSpec, type SceneNode } from "./spec";
import {
  makeGeometry,
  makeTerrain,
  expandInstances,
  terrainHeight,
} from "./procedural";
import { makeHeightField } from "./marsDome/environment";
import { DISCUSSION_STAGE_DATA } from "./marsDome/stage";
import { buildWorld } from "./world";
import { insideShell, footprint } from "./world/architecture";
import { worldHeight } from "./world/landscape";
import { SurfaceLibrary } from "./world/surfaces";
export { makeGeometry, expandInstances, terrainHeight } from "./procedural";
const marsHeightAt = makeHeightField();
// 保护区与视线目标全部来自 DISCUSSION_STAGE_DATA 唯一数据源。
const protectedBox = new T.Box3(
  new T.Vector3(...DISCUSSION_STAGE_DATA.protectedBox.min),
  new T.Vector3(...DISCUSSION_STAGE_DATA.protectedBox.max),
);
export const avatarTargets = DISCUSSION_STAGE_DATA.seats.flatMap((s) => {
  const [x, , z] = s.position;
  const y = DISCUSSION_STAGE_DATA.gazeY;
  return [
    [x, y, z],
    [x, y + 0.55, z],
    [x - 0.2, y + 0.25, z],
    [x + 0.2, y + 0.25, z],
  ].map((p) => new T.Vector3(...(p as [number, number, number])));
});
// 全场景共用同一舞台机位，火星和全景环境使用更长的远裁剪距离。
const stageCamera = new T.Vector3(...DISCUSSION_STAGE_DATA.camera.position);
const makeCompositionCamera = (far: number) => {
  const cam = new T.PerspectiveCamera(
    DISCUSSION_STAGE_DATA.camera.fov,
    1.6,
    DISCUSSION_STAGE_DATA.camera.near,
    far,
  );
  cam.position.copy(stageCamera);
  cam.lookAt(...DISCUSSION_STAGE_DATA.camera.target);
  cam.updateMatrixWorld(true);
  return cam;
};
const compositionCamera = makeCompositionCamera(80);
const marsCompositionCamera = makeCompositionCamera(6000);
function viewConfig(spec: SceneSpec) {
  return spec.environment.basePreset === "mars-dome" || spec.plan?.world
    ? {
        camera: stageCamera,
        targets: avatarTargets,
        viewCamera: marsCompositionCamera,
      }
    : {
        camera: stageCamera,
        targets: avatarTargets,
        viewCamera: compositionCamera,
      };
}
function centerInView(box: T.Box3, camera = compositionCamera) {
  if (box.max.y <= 0.13) return true;
  const p = box.getCenter(new T.Vector3()).project(camera);
  return Math.abs(p.x) <= 0.95 && p.z < 1;
}
export function blocksView(
  box: T.Box3,
  camera: T.Vector3,
  targets = avatarTargets,
): boolean {
  return targets.some((target) => {
    const distance = camera.distanceTo(target);
    const hit = new T.Ray(
      camera,
      target.clone().sub(camera).normalize(),
    ).intersectBox(box, new T.Vector3());
    return hit !== null && hit.distanceTo(camera) < distance - 0.15;
  });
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
function nodeObject(
  n: SceneNode,
  definition: string,
  geometry: (g: any) => T.BufferGeometry,
  mats: Map<string, T.Material>,
): T.Object3D {
  let o: T.Group | T.Mesh;
  if (n.kind === "group") {
    const group = new T.Group();
    for (const child of n.children)
      group.add(nodeObject(child, definition, geometry, mats));
    o = group;
  } else {
    try {
      o = new T.Mesh(geometry(n.geometry), mats.get(n.material));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw new SceneObjectError("definitions", definition, error.message);
    }
  }
  transform(o, n);
  return o;
}
function leafBounds(item: T.Object3D): { mesh: T.Mesh; box: T.Box3 }[] {
  item.updateMatrixWorld(true);
  const leaves: { mesh: T.Mesh; box: T.Box3 }[] = [];
  item.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.geometry.computeBoundingBox();
      leaves.push({
        mesh: o,
        box: o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld),
      });
    }
  });
  return leaves;
}
function within(b: T.Box3, spec: SceneSpec, exterior?: boolean) {
  const [width, depth] = spec.environment.groundSize;
  const shell = spec.plan?.architecture;
  if (exterior) {
    const nearest = b.clampPoint(new T.Vector3(), new T.Vector3());
    const clearance = shell
      ? footprint(shell, nearest.x, nearest.z) - shell.radius
      : Math.hypot(nearest.x, nearest.z) - 18;
    return (
      clearance > 0.5 &&
      b.min.y >= -9 &&
      b.max.y <= 25 &&
      Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) <= 56
    );
  }
  if (shell && !insideShell(shell, b)) return false;
  return (
    b.min.x >= -width / 2 - 0.001 &&
    b.max.x <= width / 2 + 0.001 &&
    b.min.z >= -depth / 2 - 0.001 &&
    b.max.z <= depth / 2 + 0.001 &&
    b.min.y >= -3.5 &&
    b.max.y <= 9
  );
}
export interface BuiltScene {
  root: T.Group;
  instances: ReturnType<typeof expandInstances>;
  core: T.Group;
  spec: SceneSpec;
  triangles: number;
  meshCount: number;
  world?: ReturnType<typeof buildWorld>;
  warnings: string[];
  updateCutaway: (camera: T.Vector3) => boolean;
  dispose: () => void;
}
export function buildScene(
  input: unknown,
  detail: "none" | "standard" | "high" = "none",
): BuiltScene {
  const spec = parseScene(input);
  if (spec.materials.length > 31) throw Error("材质总数超过32（包含地面）");
  const basePreset = spec.environment.basePreset;
  const view = viewConfig(spec);
  const root = new T.Group(),
    core = new T.Group();
  root.name = "composed-environment";
  core.name = "composed-core";
  root.add(core);
  const geometries = new Map<string, T.BufferGeometry>(),
    mats = new Map<string, T.Material>();
  const extraMaterials: T.Material[] = [];
  const surfaces = new SurfaceLibrary(detail);
  let world: ReturnType<typeof buildWorld> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    root.traverse((o) => {
      if (o instanceof T.Light && o.shadow) o.shadow.dispose();
      if (o instanceof T.InstancedMesh) o.dispose();
    });
    geometries.forEach((g) => g.dispose());
    world?.dispose();
    surfaces.dispose();
    mats.forEach((m) => m.dispose());
    extraMaterials.forEach((m) => m.dispose());
  };
  try {
    for (const m of spec.materials) mats.set(m.id, surfaces.make(m));
    if (spec.plan?.world) {
      world = buildWorld(spec, surfaces, detail !== "standard");
      root.add(world.root);
      if (
        world.triangles > 100000 ||
        world.instances > 4096 ||
        world.meshes > 128
      )
        throw Error("环境超过程序化建筑或地形预算");
      if (world.materials + mats.size > 32)
        throw Error("场景材质过多，请减少道具材质");
    }
    const geometry = (g: any) => {
      const key = JSON.stringify(g);
      if (!geometries.has(key)) geometries.set(key, makeGeometry(g));
      return geometries.get(key)!;
    };
    const defs = new Map(spec.definitions.map((d) => [d.id, d.node]));
    const batches = new Map<
      string,
      { geo: T.BufferGeometry; mat: T.Material; matrices: T.Matrix4[] }
    >();
    const cutaways: { mesh: T.Mesh; box: T.Box3 }[] = [];
    const lastCutawayCamera = new T.Vector3(Infinity, Infinity, Infinity);
    const [width, depth] = spec.environment.groundSize;
    let meshCount = 0,
      triangles = world
        ? world.triangles
        : spec.environment.terrain
          ? 48 * 48 * 2
          : basePreset
            ? 0
            : 2;
    const instances = expandInstances(spec);
    for (const i of instances) {
      const item = new T.Group();
      item.name = i.id;
      item.add(nodeObject(defs.get(i.definition)!, i.definition, geometry, mats));
      transform(item, i);
      const leaves = leafBounds(item);
      for (const leaf of leaves) {
        meshCount++;
        triangles +=
          (leaf.mesh.geometry.index?.count ||
            leaf.mesh.geometry.attributes.position.count) / 3;
      }
      if (meshCount > 300 || triangles > 150000)
        throw Error("场景超过300个网格部件或150000个三角面");
      if (i.role === "core") {
        const b = new T.Box3().setFromObject(item),
          size = b.getSize(new T.Vector3());
        const holder = new T.Group();
        holder.add(item);
        holder.scale.setScalar(1.5 / Math.max(size.x, size.y, size.z));
        holder.updateMatrixWorld(true);
        const fit = new T.Box3().setFromObject(holder),
          center = fit.getCenter(new T.Vector3());
        // 核心物体落点：教室与火星穹顶共用 DISCUSSION_STAGE_DATA.core。
        const { y: coreY, z: coreZ } = DISCUSSION_STAGE_DATA.core;
        void basePreset;
        holder.position.set(-center.x, coreY - fit.min.y, coreZ - center.z);
        holder.traverse((o) => {
          if (o instanceof T.Mesh) {
            o.userData.generated = true;
            o.castShadow = !(o.material as T.Material).transparent;
            o.receiveShadow = true;
          }
        });
        core.add(holder);
        continue;
      }
      for (const { mesh, box } of leaves) {
        if (!within(box, spec, i.exterior))
          throw new SceneObjectError("instances", i.id, "超出场景边界");
        // V1 preserves the existing whole-object protection behavior.
        const checked =
          spec.version === 1 ? new T.Box3().setFromObject(item) : box;
        if (checked.intersectsBox(protectedBox))
          throw new SceneObjectError("instances", i.id, "侵入人物或讨论桌保护区");
        if (
          spec.version === 2 &&
          box.max.y > 0.3 &&
          blocksView(box, view.camera, view.targets)
        )
          throw new SceneObjectError("instances", i.id, "遮挡默认视角人物");
        if ((i.cutaway || i.exterior) && box.max.y > 1.2) {
          const visible = new T.Mesh(mesh.geometry, mesh.material);
          visible.applyMatrix4(mesh.matrixWorld);
          visible.castShadow = !(mesh.material as T.Material).transparent;
          visible.receiveShadow = true;
          root.add(visible);
          cutaways.push({ mesh: visible, box });
        } else {
          const material = mesh.material as T.Material,
            key = mesh.geometry.uuid + material.uuid;
          const batch = batches.get(key) || {
            geo: mesh.geometry,
            mat: material,
            matrices: [],
          };
          batch.matrices.push(mesh.matrixWorld.clone());
          batches.set(key, batch);
        }
      }
    }
    for (const b of batches.values()) {
      const m = new T.InstancedMesh(b.geo, b.mat, b.matrices.length);
      b.matrices.forEach((v, i) => m.setMatrixAt(i, v));
      m.castShadow = !b.mat.transparent;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      root.add(m);
    }
    if (!basePreset) {
      if (!world) {
        const ground = makeTerrain(spec);
        geometries.set("__ground", ground);
        ground.computeBoundingBox();
        if (ground.boundingBox!.min.y < -3.5 || ground.boundingBox!.max.y > 9)
          throw Error("地形高度超出边界");
        const groundMat = new T.MeshStandardMaterial({
          color: spec.environment.ground,
          roughness: 0.9,
          side: T.DoubleSide,
        });
        extraMaterials.push(groundMat);
        const floor = new T.Mesh(ground, groundMat);
        floor.position.y = spec.environment.terrain ? 0 : -0.01;
        floor.receiveShadow = true;
        root.add(floor);
      }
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
      if (world) {
        if (!sun.position.lengthSq()) sun.position.set(-4, 9, 5);
        sun.position.setLength(34);
        sun.shadow.radius = 3;
        sun.shadow.blurSamples = 8;
      }
      sun.castShadow = true;
      const shadowSize = world && detail === "standard" ? 1024 : 2048;
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.045;
      Object.assign(sun.shadow.camera, {
        left: world ? -19 : -width / 2,
        right: world ? 19 : width / 2,
        top: world ? 19 : depth / 2,
        bottom: world ? -19 : -depth / 2,
        near: 0.1,
        far: 65,
      });
      root.add(sun);
      for (const p of spec.lighting.points) {
        const light = new T.PointLight(p.color, p.intensity, p.distance, 2);
        light.position.fromArray(p.position);
        root.add(light);
      }
    }
    return {
      root,
      core,
      instances,
      spec,
      meshCount,
      triangles,
      world,
      warnings: [],
      dispose,
      updateCutaway(camera) {
        if (camera.distanceToSquared(lastCutawayCamera) < 1e-6) return false;
        lastCutawayCamera.copy(camera);
        let changed = false;
        for (const c of cutaways) {
          const visible = !blocksView(c.box, camera, view.targets);
          if (c.mesh.visible !== visible) {
            c.mesh.visible = visible;
            changed = true;
          }
        }
        return changed;
      },
    };
  } catch (e) {
    dispose();
    throw e;
  }
}
export function fitSceneLayout(input: unknown): {
  spec: SceneSpec;
  warnings: string[];
} {
  const spec = parseScene(input),
    warnings: string[] = [],
    defs = new Map(spec.definitions.map((d) => [d.id, d.node]));
  const basePreset = spec.environment.basePreset;
  const view = viewConfig(spec);
  const [width, depth] = spec.environment.groundSize,
    resources: T.BufferGeometry[] = [];
  const material = new T.MeshBasicMaterial(),
    mats = new Map(spec.materials.map((m) => [m.id, material]));
  const geometry = (g: any) => {
    const geo = makeGeometry(g);
    resources.push(geo);
    return geo;
  };
  const overrides = new Map(spec.layoutOverrides.map((o) => [o.id, o]));
  try {
    for (const i of expandInstances(spec)) {
      if (i.role === "core") continue;
      const item = new T.Group();
      item.add(nodeObject(defs.get(i.definition)!, i.definition, geometry, mats));
      transform(item, i);
      let leaves = leafBounds(item),
        bounds = new T.Box3().setFromObject(item),
        size = bounds.getSize(new T.Vector3());
      const factor = Math.min(
        1,
        (i.exterior ? 22 : width - 0.2) / size.x,
        (i.exterior ? 22 : depth - 0.2) / size.z,
        (i.exterior ? 18 : 8.8) / size.y,
      );
      if (factor < 1) {
        if (spec.version === 1 || factor < 0.35)
          throw new SceneObjectError(
            "instances", i.id, "尺寸过大：" +
              size
                .toArray()
                .map((v) => v.toFixed(1))
                .join("×"),
          );
        i.scale = i.scale.map((v) => v * factor) as [number, number, number];
        if (spec.distributions.length)
          overrides.set(i.id, {
            id: i.id,
            position: i.position,
            scale: i.scale,
          });
        else spec.instances.find((v) => v.id === i.id)!.scale = i.scale;
        transform(item, i);
        leaves = leafBounds(item);
        bounds = new T.Box3().setFromObject(item);
        warnings.push("已按空间尺度缩放 " + i.id);
      }
      const distribution = spec.distributions.find(
        (d) => d.type === "scatter" && i.id.startsWith(d.id + "-"),
      );
      if (
        distribution?.area &&
        (i.position[0] < distribution.area[0] ||
          i.position[0] > distribution.area[2] ||
          i.position[2] < distribution.area[1] ||
          i.position[2] > distribution.area[3])
      )
        warnings.push("已将 " + i.id + " 分布到附近空闲区域");
      const lowSurface =
        spec.version === 2 && bounds.max.y <= 0.13 && bounds.min.y >= -0.15;
      const ground = lowSurface
        ? 0
        : basePreset === "mars-dome"
          ? marsHeightAt.sample(i.position[0], i.position[2])
          : terrainHeight(
              i.position[0],
              i.position[2],
              spec.environment.terrain,
            );
      const dy = bounds.min.y < ground - 0.001 ? ground - bounds.min.y : 0;
      const dx =
        bounds.min.x < -width / 2 + 0.02
          ? -width / 2 + 0.02 - bounds.min.x
          : bounds.max.x > width / 2 - 0.02
            ? width / 2 - 0.02 - bounds.max.x
            : 0;
      const dz =
        bounds.min.z < -depth / 2 + 0.02
          ? -depth / 2 + 0.02 - bounds.min.z
          : bounds.max.z > depth / 2 - 0.02
            ? depth / 2 - 0.02 - bounds.max.z
            : 0;
      const base = i.exterior
        ? new T.Vector3(
            0,
            worldHeight(spec, i.position[0], i.position[2]) - bounds.min.y,
            0,
          )
        : new T.Vector3(dx, dy, dz);
      const valid = (shift: T.Vector3) => {
        const boxes = spec.version === 1 ? [bounds] : leaves.map((l) => l.box);
        return boxes.every((b) => {
          const moved = b.clone().translate(shift);
          return (
            within(moved, spec, i.exterior) &&
            !moved.intersectsBox(protectedBox) &&
            !(
              spec.version === 2 &&
              moved.max.y > 0.3 &&
              (blocksView(moved, view.camera, view.targets) ||
                (!spec.plan?.world && !centerInView(moved, view.viewCamera)))
            )
          );
        });
      };
      let chosen: T.Vector3 | undefined = valid(base) ? base : undefined;
      if (!chosen && !i.exterior) {
        const candidates = [
          new T.Vector3(-4.3 - bounds.max.x, dy, dz),
          new T.Vector3(4.3 - bounds.min.x, dy, dz),
          new T.Vector3(dx, dy, -3.3 - bounds.max.z),
        ];
        // Move by small increments along the planned zone before larger displacements.
        for (let r = 0.5; r <= 20; r += 0.5)
          candidates.push(
            base.clone().add(new T.Vector3(0, 0, -r)),
            base.clone().add(new T.Vector3(-r, 0, 0)),
            base.clone().add(new T.Vector3(r, 0, 0)),
          );
        if (spec.plan?.world) {
          for (let r = 0.5; r <= 18; r += 0.5)
            candidates.push(base.clone().add(new T.Vector3(0, 0, r)));
        }
        chosen = candidates
          .filter(valid)
          .sort((a, b) => a.lengthSq() - b.lengthSq())[0];
      }
      if (!chosen)
        throw new SceneObjectError("instances", i.id, "无法避让讨论区或人物视线，请调整设计");
      if (chosen.length() > (spec.plan?.world ? 0.0001 : 0.01)) {
        const position = new T.Vector3(...i.position).add(chosen).toArray() as [
          number,
          number,
          number,
        ];
        if (spec.distributions.length)
          overrides.set(i.id, { ...overrides.get(i.id), id: i.id, position });
        else {
          const target = spec.instances.find((v) => v.id === i.id)!;
          target.position = position;
        }
        warnings.push("已调整 " + i.id + " 的落地、避让或视线位置");
      }
    }
    spec.layoutOverrides = [...overrides.values()];
  } finally {
    resources.forEach((g) => g.dispose());
    material.dispose();
  }
  return { spec, warnings };
}
