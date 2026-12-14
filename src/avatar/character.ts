import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  PoseController,
  mapRig,
  roles,
  validateConfig,
  type RigConfig,
  type Axis,
} from "./pose";

export type Action = "nod" | "raise" | "reset";
export interface CharacterProfile {
  rotationY: number;
  restPose: Record<string, { axis: Axis; degrees: number }>;
  joints: RigConfig;
}
export interface CharacterHandle {
  readonly root: T.Group;
  readonly controller: PoseController;
  play(action: Action): boolean;
  update(dt: number): void;
  dispose(): void;
}
export interface LoadOptions {
  profile?: CharacterProfile;
  /** 归一化后的目标身高（世界单位），默认 2.35 */
  targetHeight?: number;
  dracoPath?: string;
}
const axes = {
  x: new T.Vector3(1, 0, 0),
  y: new T.Vector3(0, 1, 0),
  z: new T.Vector3(0, 0, 1),
};

function disposeTree(root: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>(),
    materials = new Set<T.Material>(),
    textures = new Set<T.Texture>(),
    skeletons = new Set<T.Skeleton>();
  root.traverse((o) => {
    const m = o as T.Mesh;
    if (m.geometry) geometries.add(m.geometry);
    if (m.material)
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        materials.add(mat);
        for (const value of Object.values(mat))
          if (value instanceof T.Texture) textures.add(value);
      }
    if ((o as T.SkinnedMesh).isSkinnedMesh)
      skeletons.add((o as T.SkinnedMesh).skeleton);
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const s of skeletons) s.dispose();
  for (const t of textures) {
    const data = t.source.data;
    if (typeof ImageBitmap !== "undefined" && data instanceof ImageBitmap)
      data.close();
    t.dispose();
  }
}

/**
 * 加载一个 Tripo 人物 GLB 并完成绑定。
 * profile 传入 character-profile.json 的内容（每人一份）。
 * 返回的 root 已归一化（脚踩 y=0、统一身高），直接 scene.add(character.root) 即可。
 */
export async function loadCharacter(
  url: string,
  options: LoadOptions = {},
): Promise<CharacterHandle> {
  const loader = new GLTFLoader();
  if (options.dracoPath !== undefined)
    loader.setDRACOLoader(new DRACOLoader().setDecoderPath(options.dracoPath));
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const candidate = gltf.scene;
  const profile = options.profile;
  if (profile) {
    candidate.rotation.y += T.MathUtils.degToRad(profile.rotationY);
    // Tripo 绑定的 A-pose 修正：把四肢回正为自然站立
    for (const [suffix, offset] of Object.entries(profile.restPose)) {
      let joint: T.Bone | undefined;
      candidate.traverse((o) => {
        if (
          (o as T.Bone).isBone &&
          o.name.replace(/^mixamorig\d*[:_]?/i, "") === suffix
        )
          joint = o as T.Bone;
      });
      if (joint)
        joint.quaternion.multiply(
          new T.Quaternion().setFromAxisAngle(
            axes[offset.axis],
            T.MathUtils.degToRad(offset.degrees),
          ),
        );
    }
  }
  candidate.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(candidate);
  const size = box.getSize(new T.Vector3());
  if (box.isEmpty() || !Number.isFinite(size.y) || size.y <= 0) {
    disposeTree(candidate);
    throw new Error("模型没有有效的可见几何体");
  }
  // 独立 wrapper 缩放，不改动骨骼局部变换
  const wrapper = new T.Group();
  wrapper.add(candidate);
  wrapper.scale.setScalar((options.targetHeight ?? 2.35) / size.y);
  wrapper.updateMatrixWorld(true);
  const fitted = new T.Box3().setFromObject(wrapper);
  const center = fitted.getCenter(new T.Vector3());
  wrapper.position.set(-center.x, -fitted.min.y, -center.z);
  wrapper.updateMatrixWorld(true);
  wrapper.traverse((o) => {
    const m = o as T.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  const controller = new PoseController(
    wrapper,
    profile ? validatedJoints(profile, wrapper) : mapRig(wrapper),
  );
  return {
    root: wrapper,
    controller,
    play: (action: Action) => controller.play(action),
    update: (dt: number) => controller.update(dt),
    dispose() {
      disposeTree(wrapper);
      controller.resetImmediately();
    },
  };
}

/** 把 profile 里的 joints 解析到实际骨骼名（GLTFLoader 可能清理骨骼名中的冒号）。 */
function validatedJoints(
  profile: CharacterProfile,
  root: T.Object3D,
): RigConfig {
  const detected = mapRig(root);
  const input = JSON.parse(JSON.stringify(profile.joints)) as RigConfig;
  for (const role of roles) input[role].bone = detected[role].bone;
  return validateConfig(input, root);
}

/** 读取模型同目录的 profile JSON。 */
export async function fetchProfile(url: string): Promise<CharacterProfile> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`无法读取人物配置：${url}`);
  return response.json() as Promise<CharacterProfile>;
}
