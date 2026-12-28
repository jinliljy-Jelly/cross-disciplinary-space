// 火星科研穹顶预设工厂：组装参考环境与建筑，提供统一生命周期接口。
import * as THREE from "three";
import { createMarsEnvironment } from "./environment";
import { createMarsArchitecture, type MarsArchitecture } from "./architecture";

export { MARS_DOME_STAGE } from "./stage";
export { marsDomeProfile } from "./profiles";
export { DIMS as MARS_DOME_DIMS } from "./architecture";
export { PAD_RADIUS, DOME_RING } from "./environment";

export type { DomeConstructionState } from "./architecture";

export interface MarsDomePreset extends Pick<MarsArchitecture, "setDomeBuilt" | "getConstructionState" | "restoreStage" | "isTransitioning"> {
  root: THREE.Group;
  table: THREE.Mesh;
  miniature: THREE.Group;
  setGlassMode(mode: "normal" | "shade", duration?: number): void;
  update(dt: number, elapsed: number): void;
  applyAtmosphere(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

export function createMarsDomePreset(
  renderer: THREE.WebGLRenderer,
): MarsDomePreset {
  const root = new THREE.Group();
  root.name = "mars-dome-preset";

  const environment = createMarsEnvironment(renderer);
  const architecture = createMarsArchitecture((k) =>
    environment.setGlassDim(k),
  );
  root.add(environment.root);
  root.add(architecture.root);

  let disposed = false;
  return {
    root,
    table: architecture.table,
    miniature: architecture.miniature,
    setDomeBuilt: architecture.setDomeBuilt,
    getConstructionState: architecture.getConstructionState,
    restoreStage: architecture.restoreStage,
    isTransitioning: architecture.isTransitioning,
    setGlassMode(mode, duration) {
      architecture.setGlassMode(mode, duration);
    },
    update(dt, elapsed) {
      architecture.update(dt);
      environment.update(dt, elapsed);
    },
    applyAtmosphere(scene, targetRenderer) {
      environment.applyAtmosphere(scene, targetRenderer);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      architecture.dispose();
      environment.dispose();
      root.removeFromParent();
    },
  };
}
