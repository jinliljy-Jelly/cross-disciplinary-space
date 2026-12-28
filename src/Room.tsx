import { buildScene, type BuiltScene } from "./scene/builder";
import type { SceneSpec } from "./scene/spec";
import {
  createMarsDomePreset,
  MARS_DOME_STAGE,
  type MarsDomePreset,
  type DomeConstructionState,
} from "./scene/marsDome";
import {
  DISCUSSION_STAGE_DATA,
  LEGACY_STAGE,
  type StageConfig,
} from "./scene/marsDome/stage";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { presets, type ThemeChoice, type ThemeConfig } from "./themes";
import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  loadCharacter,
  fetchProfile,
  type CharacterHandle,
  type CharacterProfile,
} from "./avatar/character";
import { BoneAvatar } from "./avatar/controller";
import type { Member } from "./contracts";
import { createBrainstormLayer } from "./brainstorm/layer";
import type { Brainstorm } from "./brainstorm/useBrainstorm";
const constructionLabels: Record<DomeConstructionState, string> = {
  empty: "建设穹顶",
  building: "建设中…",
  built: "拆除穹顶",
  removing: "拆除中…",
};

export function Room({
  sceneSpec,
  preview = false,
  paused = false,
  modelUrl,
  theme = presets.classroom,
  themeChoice,
  slots,
  hiddenSeats=[],
  brainstorm,
  showScene,
  showRestore,
  onSceneReady,
  cleanShot = false,
  speaker,
  messageId,
  readingPaused = false,
  thinking,
  onHover,
  onSummary,
  onClick,
  onLoad,
  retryModels = 0,
}: {
  theme?: ThemeConfig;
  sceneSpec?: SceneSpec;
  preview?: boolean;
  paused?: boolean;
  modelUrl?: string;
  themeChoice?: ThemeChoice;
  slots: (Member | null)[];
  hiddenSeats?: boolean[];
  brainstorm?: Brainstorm;
  showScene?: 0 | 1 | 2;
  showRestore?: number;
  onSceneReady?: (ready: boolean) => void;
  cleanShot?: boolean;
  speaker: string;
  messageId?: string;
  readingPaused?: boolean;
  thinking: boolean;
  onHover: (id: string | null) => void;
  onSummary?: () => void;
  onClick: (i: number) => void;
  retryModels?: number;
  onLoad: (s: string) => void;
}) {
  // 主题预设或 AI 场景以火星穹顶为 basePreset 时，都使用穹顶舞台与预设环境。
  const marsDome =
    sceneSpec?.environment.basePreset === "mars-dome" ||
    (!preview &&
      (themeChoice === "mars-dome" ||
        (!themeChoice && theme.preset === "mars-dome")));
  const stage: StageConfig = marsDome ? MARS_DOME_STAGE : LEGACY_STAGE;
  const [glassShaded, setGlassShaded] = useState(false);
  const [construction, setConstruction] = useState<DomeConstructionState>("empty");
  const buildToggle = useRef<() => void>(() => {});
  const stageCue = useRef<(target?: 0 | 1 | 2, restore?: number) => void>(() => {});
  const glassToggle = useRef<() => void>(() => {});
  useEffect(() => {
    if (!marsDome) return;
    const key = (e: KeyboardEvent) => {
      const shortcut = e.key.toLowerCase();
      if (
        (shortcut !== "g" && shortcut !== "b") ||
        e.isComposing || e.keyCode === 229 || e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)
      )
        return;
      if (document.querySelector(".scrim")) return;
      if (shortcut === "b") buildToggle.current();
      else glassToggle.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [marsDome]);
  const host = useRef<HTMLDivElement>(null);
  const ideaTitle = useRef<HTMLDivElement>(null);
  const latestSpec = useRef(sceneSpec);
  latestSpec.current = sceneSpec;
  const swapEnvironment = useRef<(spec?: SceneSpec) => void>(() => {});
  useEffect(() => {
    swapEnvironment.current(sceneSpec);
  }, [sceneSpec]);
  const resetCamera = useRef<() => void>(() => {});
  const cameraPose = useRef<{
    key: string;
    position: T.Vector3;
    target: T.Vector3;
  } | null>(null);
  const currentRoom = { hiddenSeats, speaker, messageId, readingPaused, thinking, onHover, onSummary, onClick, paused, brainstorm, cleanShot, onSceneReady };
  const state = useRef(currentRoom);
  state.current = currentRoom;
  useEffect(() => {
    if (!host.current) return;
    let dead = false;
    const container = host.current;
    const seats = stage.seats;
    const positions = seats.map((s) => s.position);
    setConstruction("empty");
    setGlassShaded(false);
    glassToggle.current = () => {};
    const scene = new T.Scene();
    let ideas: ReturnType<typeof createBrainstormLayer> | undefined;
    if (!marsDome) {
      scene.background = new T.Color(theme.sky);
      scene.fog = new T.Fog(theme.sky, 24, 45);
    }
    const camera = new T.PerspectiveCamera(
      stage.camera.fov,
      1,
      stage.camera.near,
      stage.camera.far,
    );
    const wideScene = !marsDome && latestSpec.current?.version === 2;
    camera.position.set(...stage.camera.position);
    camera.lookAt(...stage.camera.target);
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true });
    } catch {
      onLoad("浏览器无法启动 WebGL，请启用硬件加速");
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, stage.pixelRatioCap));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = marsDome ? T.VSMShadowMap : T.PCFSoftShadowMap;
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = stage.exposure;
    container.append(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...stage.camera.target);
    controls.enableDamping = true;
    controls.dampingFactor = stage.controls.dampingFactor;
    controls.enablePan = false;
    controls.minDistance = stage.controls.minDistance;
    controls.maxDistance = stage.controls.maxDistance;
    controls.minPolarAngle = stage.controls.minPolarAngle;
    controls.maxPolarAngle = stage.controls.maxPolarAngle;
    controls.update();
    controls.saveState();
    if (cameraPose.current?.key === stage.id) {
      camera.position.copy(cameraPose.current.position);
      controls.target.copy(cameraPose.current.target);
      controls.update();
    }
    resetCamera.current = () => {
      controls.reset();
      ideas?.hover();
      state.current.onHover(null);
    };
    let pointerStart: T.Vector2 | null = null;
    let dragged = false;
    const down = (e: PointerEvent) => {
      pointerStart = new T.Vector2(e.clientX, e.clientY);
      dragged = false;
    };
    const track = (e: PointerEvent) => {
      if (
        pointerStart &&
        e.buttons &&
        pointerStart.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 5
      ) {
        dragged = true;
        ideas?.hover();
        state.current.onHover(null);
      }
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", track);

    const legacyEnvironment = new T.Group();
    scene.add(legacyEnvironment);
    let presetEnv: MarsDomePreset | null = null;
    if (marsDome) {
      const dome = createMarsDomePreset(renderer);
      presetEnv = dome;
      scene.add(dome.root);
      let shaded = false;
      let previousRestore: number | undefined;
      let previousScene: number | undefined;
      stageCue.current = (target, restore) => {
        if (target === undefined) {
          previousScene = undefined;
          return;
        }
        if (previousScene === undefined || restore !== previousRestore || dome.isTransitioning()) {
          dome.restoreStage(target);
          renderer.shadowMap.needsUpdate = true;
          setConstruction(dome.getConstructionState());
          shaded = target === 2;
          setGlassShaded(shaded);
          state.current.onSceneReady?.(true);
        } else if (target !== previousScene) {
          const built = dome.getConstructionState() === "built";
          if (built !== (target > 0)) buildToggle.current();
          if (target > 0 && shaded !== (target === 2)) glassToggle.current();
        }
        previousRestore = restore;
        previousScene = target;
      };
      buildToggle.current = () => {
        const current = dome.getConstructionState();
        if (current !== "empty" && current !== "built") return;
        dome.setDomeBuilt(current === "empty");
        state.current.onSceneReady?.(false);
        setConstruction(dome.getConstructionState());
        shaded = false;
        setGlassShaded(false);
      };
      glassToggle.current = () => {
        if (dome.getConstructionState() !== "built") return;
        shaded = !shaded;
        dome.setGlassMode(shaded ? "shade" : "normal", 1.5);
        state.current.onSceneReady?.(false);
        setGlassShaded(shaded);
      };
    } else {
      legacyEnvironment.add(new T.HemisphereLight(0xffffff, 0xaba1ba, 2.5));
      const light = new T.DirectionalLight(0xffffff, 3);
      light.position.set(2, 8, 5);
      light.castShadow = true;
      light.shadow.mapSize.set(2048, 2048);
      light.shadow.bias = -0.0005;
      light.shadow.normalBias = 0.045;
      Object.assign(light.shadow.camera, {
        left: -8,
        right: 8,
        top: 8,
        bottom: -8,
      });
      legacyEnvironment.add(light);
    }
    let environmentMode = true;
    function box(
      w: number,
      h: number,
      d: number,
      color: string,
      x: number,
      y: number,
      z: number,
    ) {
      const m = new T.Mesh(
        new T.BoxGeometry(w, h, d),
        new T.MeshStandardMaterial({ color, roughness: 0.7 }),
      );
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      (environmentMode ? legacyEnvironment : scene).add(m);
      return m;
    }
    let backWall: T.Mesh | undefined;
    let leftWall: T.Mesh | undefined;
    let rightWall: T.Mesh | undefined;
    if (!marsDome) {
      box(18, 0.12, 18, theme.ground, 0, -0.07, 0);
      backWall = box(18, 7, 0.15, theme.wall, 0, 3.45, -3);
      leftWall = box(0.15, 7, 13, "#e9e5ef", -7, 3.45, 2);
      rightWall = box(0.15, 7, 13, "#e9e5ef", 7, 3.45, 2);
      for (let x = -5; x <= 5; x += 2.5) {
        const panel = box(
          1.3,
          1.8,
          0.12,
          x % 5 === 0 ? theme.accent : theme.wall,
          x,
          2.65,
          -2.88,
        );
        panel.visible = theme.environment !== "mars";
        const lamp = box(1.7, 0.045, 0.5, "#ffffff", x, 5.2, -0.8);
        lamp.visible = theme.environment !== "mars";
        (lamp.material as T.MeshStandardMaterial).emissive.set("#ffffff");
      }
    }
    let dog: T.Group | undefined;
    let centerpiece: T.Group | undefined;
    let tail: T.Mesh | undefined;
    if (!marsDome) {
      environmentMode = false;
      const { table } = DISCUSSION_STAGE_DATA;
      const [tw, th, td] = table.top.size;
      const [tx, ty, tz] = table.top.position;
      box(tw, th, td, "#fbfaff", tx, ty, tz);
      box(table.trim.size[0], table.trim.size[1], table.trim.size[2], theme.accent, tx, table.trim.y, tz);
      for (const x of table.legs.xs)
        for (const z of table.legs.zs)
          box(table.legs.size[0], table.legs.size[1], table.legs.size[2], "#b6afc0", x, table.legs.y, z);

      dog = new T.Group();
      dog.position.set(0, 1.18, 0.75);
      scene.add(dog);
    function part(
      shape: T.BufferGeometry,
      color: string,
      x: number,
      y: number,
      z: number,
      s: [number, number, number],
    ) {
      const m = new T.Mesh(
        shape,
        new T.MeshStandardMaterial({ color, metalness: 0.22, roughness: 0.32 }),
      );
      m.position.set(x, y, z);
      m.scale.set(...s);
      m.castShadow = true;
      m.userData.dog = true;
      dog!.add(m);
      return m;
    }
    const sphere = () => new T.SphereGeometry(1, 24, 16);
    part(sphere(), "#efedf7", 0, 0.39, 0, [0.29, 0.24, 0.42]);
    part(sphere(), "#f8f7ff", 0, 0.77, 0.2, [0.32, 0.29, 0.3]);
    part(sphere(), "#35354e", 0, 0.79, 0.435, [0.255, 0.18, 0.065]);
    for (const x of [-0.11, 0.11]) {
      const eye = part(
        sphere(),
        "#6de7e5",
        x,
        0.81,
        0.49,
        [0.048, 0.07, 0.014],
      );
      (eye.material as T.MeshStandardMaterial).emissive.set("#239eaa");
    }
    for (const x of [-0.28, 0.28])
      part(sphere(), "#ac83ce", x, 0.76, 0.18, [0.09, 0.22, 0.16]);
    for (const x of [-0.2, 0.2])
      for (const z of [-0.25, 0.25]) {
        part(
          new T.CylinderGeometry(0.055, 0.075, 0.26, 12),
          "#d0c8df",
          x,
          0.15,
          z,
          [1, 1, 1],
        );
        part(sphere(), "#a38abd", x, 0.035, z + 0.04, [0.1, 0.055, 0.14]);
      }
    tail = part(
      new T.CapsuleGeometry(0.045, 0.2, 4, 8),
      "#aa89cb",
      0,
      0.54,
      -0.44,
      [1, 1, 1],
    );
    tail.rotation.x = -0.7;
    dog.visible = theme.centralObject === "dog";
    centerpiece = new T.Group();
    centerpiece.position.set(0, DISCUSSION_STAGE_DATA.core.y, DISCUSSION_STAGE_DATA.core.z);
    scene.add(centerpiece);
    function piece(
      geo: T.BufferGeometry,
      color: string,
      x: number,
      y: number,
      z: number,
    ) {
      const mesh = new T.Mesh(
        geo,
        new T.MeshStandardMaterial({ color, roughness: 0.5 }),
      );
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.userData.dog = true;
      centerpiece!.add(mesh);
      return mesh;
    }
    if (theme.centralObject === "rover") {
      piece(new T.BoxGeometry(0.65, 0.22, 0.8), "#dedbd4", 0, 0.27, 0);
      piece(new T.BoxGeometry(0.8, 0.025, 0.45), "#4b5c7e", 0, 0.4, -0.12);
      piece(
        new T.CylinderGeometry(0.025, 0.025, 0.45, 8),
        theme.accent,
        0,
        0.6,
        0.22,
      );
      piece(new T.BoxGeometry(0.24, 0.12, 0.12), "#c7dce4", 0, 0.85, 0.22);
      for (const x of [-0.36, 0.36])
        for (const z of [-0.28, 0, 0.28]) {
          const wheel = piece(
            new T.CylinderGeometry(0.12, 0.12, 0.1, 12),
            "#393b43",
            x,
            0.12,
            z,
          );
          wheel.rotation.z = Math.PI / 2;
        }
    } else if (theme.centralObject === "prototype") {
      piece(
        new T.CylinderGeometry(0.5, 0.55, 0.08, 32),
        theme.accent,
        0,
        0.02,
        0,
      );
      piece(new T.BoxGeometry(0.48, 0.42, 0.48), theme.wall, 0, 0.27, 0);
      piece(new T.IcosahedronGeometry(0.25, 1), theme.accent, 0, 0.67, 0);
      }
    }
    if (!marsDome) {
      environmentMode = true;
      if (theme.environment === "mars") {
        const habitat = new T.Mesh(
          new T.SphereGeometry(1.8, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
          new T.MeshStandardMaterial({ color: "#ded4c7", roughness: 0.65 }),
        );
        habitat.position.set(-4, 0, -4);
        habitat.scale.y = 0.65;
        legacyEnvironment.add(habitat);
        box(0.7, 0.85, 0.12, "#424e60", -4, 0.43, -2.35);
        box(1.1, 0.12, 0.12, theme.accent, -4, 0.98, -2.45);
      }
      if (theme.props.includes("rocks"))
        for (let i = 0; i < 14; i++) {
          const rock = new T.Mesh(
            new T.DodecahedronGeometry(0.16 + (i % 3) * 0.12),
            new T.MeshStandardMaterial({ color: theme.ground, roughness: 1 }),
          );
          rock.position.set(
            Math.sin(i * 2.4) * (4 + (i % 3)),
            0.12,
            -1.8 - Math.abs(Math.cos(i)) * 3,
          );
          rock.scale.y = 0.55;
          legacyEnvironment.add(rock);
        }
      if (theme.props.includes("plants"))
        for (const x of [-4.6, 4.6]) {
          box(0.45, 0.5, 0.45, theme.wall, x, 0.25, -1.7);
          const crown = new T.Mesh(
            new T.IcosahedronGeometry(0.55, 1),
            new T.MeshStandardMaterial({ color: "#638d75" }),
          );
          crown.position.set(x, 1.1, -1.7);
          legacyEnvironment.add(crown);
        }
      if (theme.props.includes("screens"))
        for (const x of [-4.5, 4.5]) {
          box(1.5, 0.9, 0.07, "#30444f", x, 2, -2.7);
          box(1.1, 0.02, 0.08, theme.accent, x, 1.9, -2.64);
        }
      if (theme.props.includes("antenna")) {
        box(0.08, 2.5, 0.08, "#bfc4cd", 4.5, 1.25, -2);
        const dish = new T.Mesh(
          new T.SphereGeometry(0.55, 20, 12, 0, Math.PI),
          new T.MeshStandardMaterial({ color: "#d3d3cf", side: T.DoubleSide }),
        );
        dish.position.set(4.5, 2.5, -2);
        dish.rotation.x = -0.7;
        legacyEnvironment.add(dish);
      }
    }
    environmentMode = false;
    let composed: BuiltScene | undefined;
    let loadedModel = false;
    let framedVersion = wideScene ? 2 : 1;
    swapEnvironment.current = (spec) => {
      let candidate: BuiltScene | undefined;
      try {
        if (spec) candidate = buildScene(spec);
      } catch (e) {
        onLoad("场景构建失败：" + (e as Error).message);
        return;
      }
      composed?.dispose();
      composed = candidate;
      const overlay = composed?.spec.environment.basePreset === "mars-dome";
      const nextVersion = spec?.version === 2 ? 2 : 1;
      if (!marsDome && nextVersion !== framedVersion) {
        camera.position.set(...DISCUSSION_STAGE_DATA.camera.position);
        controls.target.set(...DISCUSSION_STAGE_DATA.camera.target);
        controls.update();
        controls.saveState();
        framedVersion = nextVersion;
      }
      renderer.shadowMap.needsUpdate = true;
      if (marsDome && presetEnv) {
        legacyEnvironment.visible = false;
        presetEnv.root.visible = !composed || overlay;
        presetEnv.miniature.visible = !composed;
        if (composed) {
          scene.add(composed.root);
          if (overlay) {
            // 火星穹顶作为基础层：保留预设天空/PMREM/雾/灯光并叠加 AI 生成物体。
            presetEnv.applyAtmosphere(scene, renderer);
          } else {
            scene.environment = null;
            scene.background = new T.Color(composed.spec.environment.sky);
            scene.fog = new T.Fog(
              composed.spec.environment.sky,
              composed.spec.environment.fogNear,
              composed.spec.environment.fogFar,
            );
          }
          renderer.toneMappingExposure = stage.exposure;
          composed.core.visible = !loadedModel;
        } else {
          presetEnv.applyAtmosphere(scene, renderer);
          renderer.toneMappingExposure = stage.exposure;
        }
      } else {
        legacyEnvironment.visible = !composed;
        if (composed) {
          scene.add(composed.root);
          scene.environment = null;
          scene.background = new T.Color(composed.spec.environment.sky);
          scene.fog = new T.Fog(
            composed.spec.environment.sky,
            composed.spec.environment.fogNear,
            composed.spec.environment.fogFar,
          );
          renderer.toneMappingExposure = stage.exposure;
          composed.core.visible = !loadedModel;
        } else {
          scene.environment = null;
          scene.background = new T.Color(theme.sky);
          scene.fog = new T.Fog(theme.sky, 24, 45);
          renderer.toneMappingExposure = stage.exposure;
        }
      }
      if (dog)
        dog.visible =
          !composed && !loadedModel && theme.centralObject === "dog";
      if (centerpiece) centerpiece.visible = !composed && !loadedModel;
      container.dataset.sceneVersion = spec
        ? String(spec.version)
        : marsDome
          ? "mars-dome"
          : "legacy";
    };
    swapEnvironment.current(latestSpec.current);
    if (modelUrl && !marsDome)
      new GLTFLoader().load(
        modelUrl,
        (gltf) => {
          if (dead) {
            gltf.scene.traverse((o) => {
              const m = o as T.Mesh;
              if (m.isMesh) {
                m.geometry.dispose();
                for (const mat of Array.isArray(m.material)
                  ? m.material
                  : [m.material])
                  mat.dispose();
              }
            });
            return;
          }
          const model = gltf.scene;
          const bounds = new T.Box3().setFromObject(model);
          const size = bounds.getSize(new T.Vector3());
          if (bounds.isEmpty()) return;
          model.scale.setScalar(1.5 / Math.max(size.x, size.y, size.z));
          const fitted = new T.Box3().setFromObject(model);
          const center = fitted.getCenter(new T.Vector3());
          model.position.set(
            -center.x,
            DISCUSSION_STAGE_DATA.core.y - fitted.min.y,
            DISCUSSION_STAGE_DATA.core.z - center.z,
          );
          model.traverse((o) => {
            const m = o as T.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
              m.userData.generated = true;
            }
          });
          scene.add(model);
          renderer.shadowMap.needsUpdate = true;
          loadedModel = true;
          if (composed) composed.core.visible = false;
          if (dog) dog.visible = false;
          if (centerpiece) centerpiece.visible = false;
        },
        undefined,
        () => onLoad("已保存模型加载失败，请检查本地文件"),
      );
    const avatars: {
      handle: CharacterHandle;
      base: T.Vector3;
      phase: number;
      head?: T.Object3D;
      rest?: T.Quaternion;
      controller: BoneAvatar;
    }[] = [];
    const failures:string[]=[];
    if(!preview)onLoad("正在加载人物…");
    Promise.all(
      slots.map(async (m, i) => {
        if (!m) return;
        if (preview) {
          const person = new T.Group();
          person.position.set(...(positions[i] as [number, number, number]));
          const mat = new T.MeshStandardMaterial({
            color: i === 0 ? "#9a88b2" : i === 3 ? "#ad9f8a" : "#96a6b4",
            roughness: 0.8,
          });
          const head = new T.Mesh(new T.SphereGeometry(0.3, 12, 8), mat);
          head.position.y = 1.8;
          const body = new T.Mesh(new T.CapsuleGeometry(0.2, 0.75, 4, 8), mat);
          body.position.y = 1.05;
          for (const x of [-0.13, 0.13]) {
            const leg = new T.Mesh(
              new T.CylinderGeometry(0.08, 0.09, 0.65, 8),
              mat,
            );
            leg.position.set(x, 0.33, 0);
            person.add(leg);
          }
          person.add(head, body);
          scene.add(person);
          return;
        }
        try {
          const base = import.meta.env.BASE_URL + "assets/models/";
          const seat = seats[i];
          // 人物加载与教室模板完全统一：读 JSON profile，不做参考姿态校准。
          const profile: CharacterProfile = await fetchProfile(
            base + m.profile + ".json",
          );
          const h = await loadCharacter(base + m.model + ".glb", {
            profile,
            targetHeight: seat.targetHeight,
          });
          if (dead) {
            h.dispose();
            return;
          }
          h.root.position.add(new T.Vector3(...positions[i]));
          if (seat.scale !== 1) h.root.scale.multiplyScalar(seat.scale);
          h.root.rotation.y = seat.yaw;
          scene.add(h.root);
          renderer.shadowMap.needsUpdate = true;
          let head: T.Object3D | undefined;
          h.root.traverse((o) => {
            if (/Head$/.test(o.name)) head = o;
          });
          avatars[i] = {
            handle: h,
            base: h.root.position.clone(),
            phase: elapsed,
            head,
            rest: head?.quaternion.clone(),
            controller: new BoneAvatar(h, {
              seat: i,
              tableYaw: Math.atan2(
                DISCUSSION_STAGE_DATA.table.top.position[0] - seat.position[0],
                DISCUSSION_STAGE_DATA.table.top.position[2] - seat.position[2],
              ),
              facingYaw: seat.yaw,
              lookClamp: seat.lookClamp,
            }),
          };
        } catch (error) {
          if(dead)return;
          failures.push(m.name);
          console.warn("人物加载失败",m.id,m.model,error);
        }
      }),
    ).then(() => {
      if (!dead) {
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
        onLoad(failures.length ? failures.join("、")+" 人物加载失败，可从姓名卡发言。" : "");
      }
    });
    for (let i = 0; i < 4; i++) {
      const target = box(
        ...DISCUSSION_STAGE_DATA.hotspot.size,
        slots[i] ? "#b99bd0" : "#d4c9df",
        positions[i][0],
        stage.floorY + 0.02,
        positions[i][2],
      );
      target.userData.slot = i;
      target.material.transparent = true;
      target.material.opacity = 0.4;
    }
    const ray = new T.Raycaster();
    const mouse = new T.Vector2();
    function pick(e: PointerEvent) {
      const r = renderer.domElement.getBoundingClientRect();
      mouse.set(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        (-(e.clientY - r.top) / r.height) * 2 + 1,
      );
      ray.setFromCamera(mouse, camera);
      const hit = ray.intersectObjects(scene.children, true);
      let obscured = false;
      for (const h of hit) {
        let visible = true;
        let miniature = false;
        let ancestor: T.Object3D | null = h.object;
        while (ancestor) {
          if (!ancestor.visible) {
            visible = false;
            break;
          }
          if (ancestor === presetEnv?.miniature) miniature = true;
          ancestor = ancestor.parent;
        }
        if (!visible) continue;
        if (h.object.userData.ideaId) {
          if (!obscured && state.current.brainstorm?.enabled) return ideas?.get(h.object.userData.ideaId) ?? null;
          continue;
        }
        // 桌面和场景实体后的纸片不可点，玻璃与装饰光点不拦截射线。
        if (h.object instanceof T.Mesh) {
          const material = Array.isArray(h.object.material)
            ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material;
          if (material?.visible && material.depthWrite && material.opacity >= 0.95) obscured = true;
        }
        if (miniature || h.object.userData.generated) return "dog";
        if (composed) {
          for(let o:T.Object3D|null=h.object;o;o=o.parent) if(o===composed.core)return "dog";
        }
        if (
          h.object.userData.dog &&
          (theme.centralObject !== "dog"
            ? h.object.parent === centerpiece
            : h.object.parent === dog)
        )
          return "dog";
        for (let i = 0; i < 4; i++) {
          let o: T.Object3D | null = h.object;
          while (o) {
            if (!state.current.hiddenSeats[i] && o === avatars[i]?.handle.root) return String(i);
            o = o.parent;
          }
        }
        if (h.object.userData.slot !== undefined && !slots[h.object.userData.slot])
          return String(h.object.userData.slot);
      }
      return null;
    }
    const move = (e: PointerEvent) => {
      if (e.buttons || e.pointerType === "touch") return;
      const hit = pick(e);
      const idea = hit && typeof hit === "object" ? hit : null;
      ideas?.hover(idea?.id);
      state.current.onHover(typeof hit === "string" ? hit : null);
    };
    const click = (e: PointerEvent) => {
      pointerStart = null;
      if (dragged) {
        dragged = false;
        return;
      }
      const id = pick(e);
      if (id && typeof id === "object") {
        ideas?.hover();
        state.current.brainstorm?.open(id);
      } else if (id === "dog") state.current.onSummary?.();
      else state.current.onClick(id === null ? -1 : Number(id));
    };
    const leave = () => {
      ideas?.hover();
      state.current.onHover(null);
    };
    renderer.domElement.addEventListener("wheel", leave, { passive: true });
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("click", click);
    renderer.domElement.addEventListener("pointerleave", leave);
    const lost = (e: Event) => {
      e.preventDefault();
      onLoad("三维预览资源不足，请关闭预览后重试");
    };
    renderer.domElement.addEventListener("webglcontextlost", lost);
    const resize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    const clock = new T.Clock();
    let elapsed = 0;
    let fpsTime = 0,
      frameCount = 0;
    let lowFrames = 0;
    let lastSpeaker = "";
    renderer.setAnimationLoop(() => {
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      if (state.current.paused) return;
      elapsed += dt;
      fpsTime += rawDt;
      frameCount++;
      if (fpsTime >= 1) {
        const fps = Math.round(frameCount / fpsTime);
        container.dataset.fps = String(fps);
        container.dataset.geometries = String(renderer.info.memory.geometries);
        lowFrames = fps < 27 ? lowFrames + 1 : 0;
        if (lowFrames >= 2 && renderer.getPixelRatio() > 0.5) {
          renderer.setPixelRatio(
            Math.max(0.5, renderer.getPixelRatio() * 0.75),
          );
          renderer.setSize(container.clientWidth, container.clientHeight);
          lowFrames = 0;
        }
        if (lowFrames >= 3 && renderer.getPixelRatio() <= 0.5) {
          renderer.shadowMap.enabled = false;
          lowFrames = 0;
          container.dataset.quality = "reduced";
        }
        fpsTime = 0;
        frameCount = 0;
      }
      for (let i = 0; i < 4; i++) {
        const a = avatars[i];
        if (!a) continue;
        const visible=!state.current.hiddenSeats[i];
        if(a.handle.root.visible!==visible){
          a.handle.root.visible=visible;
          renderer.shadowMap.needsUpdate=true;
          if(visible)a.phase=elapsed;
        }
        if(!visible)continue;
        const active = slots[i]?.id === state.current.speaker;
        const status = active
          ? state.current.thinking
            ? "thinking"
            : "speaking"
          : state.current.speaker
            ? "listening"
            : "idle";
        const next = elapsed - a.phase < 0.5 ? "entering" : status;
        a.controller.setState(next, state.current.messageId);
        const source = slots.findIndex((m) => m?.id === state.current.speaker);
        if (source >= 0)
          a.controller.lookAt(new T.Vector3(...positions[source]));
        a.controller.update(dt, state.current.readingPaused);
      }
      if (lastSpeaker !== state.current.speaker) {
        renderer.shadowMap.needsUpdate = true;
        lastSpeaker = state.current.speaker;
      }
      if (tail) tail.rotation.z = Math.sin(elapsed * 3) * 0.15;
      controls.enabled = !state.current.cleanShot;
      if (controls.enabled) controls.update();
      if (composed?.updateCutaway(camera.position))
        renderer.shadowMap.needsUpdate = true;
      if (backWall)
        backWall.visible =
          theme.environment !== "mars" && camera.position.z > -2.8;
      if (leftWall)
        leftWall.visible =
          theme.environment !== "mars" && camera.position.x > -6.8;
      if (rightWall)
        rightWall.visible =
          theme.environment !== "mars" && camera.position.x < 6.8;
      cameraPose.current = {
        key: stage.id,
        position: camera.position.clone(),
        target: controls.target.clone(),
      };
      const rect = container.getBoundingClientRect();
      const ui = container.parentElement;
      const summary = ui?.querySelector<HTMLElement>(".summary");
      let summaryBottom = rect.height;
      const panels: {el:HTMLElement;x:number;y:number;priority:number}[]=[];
      for (let i = 0; i < 4; i++) {
        const label = new T.Vector3(
          positions[i][0],
          seats[i].labelY,
          positions[i][2],
        ).project(camera);
        const anchor = ui?.querySelector<HTMLElement>(".slot-" + i);
        if (anchor) {
          anchor.style.left = ((label.x + 1) * rect.width) / 2 + "px";
          anchor.style.top = ((-label.y + 1) * rect.height) / 2 + "px";
          anchor.style.visibility = label.z > 1 ? "hidden" : "visible";
        }
        const bubbles = ui?.querySelectorAll<HTMLElement>(".speech-" + i);
        if (slots[i] && !state.current.hiddenSeats[i]) {
          const seat = seats[i];
          const point = new T.Vector3(...seat.position);
          point.y += seat.targetHeight * seat.scale;
          point.project(camera);
          // 只定位下沿，换行、分段和引用增加的高度全部向上展开。
          const headY = ((1 - point.y) * rect.height) / 2;
          const base = headY - 16;
          if (slots[i] && point.z <= 1 && Math.abs(point.x) <= 1) {
            summaryBottom = Math.min(summaryBottom, base);
          }
          bubbles?.forEach((bubble) => {
            panels.push({el:bubble,x:((point.x+1)*rect.width)/2,y:base,priority:Number(bubble.dataset.priority)});
          });
        }
      }
      layoutBubbles(panels,rect.width,rect.height,summaryBottom);
      summary?.style.setProperty("--summary-bottom", Math.floor(summaryBottom) + "px");
      if (presetEnv) {
        const before = presetEnv.getConstructionState();
        const moving = presetEnv.isTransitioning();
        presetEnv.update(dt, elapsed);
        if (moving && !presetEnv.isTransitioning()) state.current.onSceneReady?.(true);
        if (before === "building" || before === "removing") {
          renderer.shadowMap.needsUpdate = true;
          const after = presetEnv.getConstructionState();
          if (before !== after) setConstruction(after);
        }
      }
      const brainstorm = state.current.brainstorm;
      if (brainstorm?.enabled && !ideas && ideaTitle.current) {
        ideas = createBrainstormLayer(scene, camera, seats, slots, renderer.domElement, ideaTitle.current);
      }
      if (ideas) {
        const phase = presetEnv?.getConstructionState();
        const bubbles = panels.filter(({ el }) => el.style.visibility !== "hidden")
          .map(({ el }) => el.getBoundingClientRect());
        if (!brainstorm || !ideas.update(brainstorm, dt, rect, bubbles,
          phase === "building" || phase === "removing", container.dataset.quality === "reduced")) {
          ideas.dispose();
          ideas = undefined;
        }
      }
      renderer.render(scene, camera);
    });
    return () => {
      dead = true;
      observer.disconnect();
      controls.dispose();
      stageCue.current = () => {};
      resetCamera.current = () => {};
      buildToggle.current = () => {};
      glassToggle.current = () => {};
      renderer.setAnimationLoop(null);
      ideas?.dispose();
      avatars.forEach((a) => a?.controller.dispose());
      composed?.dispose();
      swapEnvironment.current = () => {};
      presetEnv?.dispose();
      scene.traverse((o) => {
        if (
          (o as T.Mesh).isMesh &&
          !avatars.some((a) => {
            let p: T.Object3D | null = o;
            while (p) {
              if (p === a?.handle.root) return true;
              p = p.parent;
            }
            return false;
          })
        ) {
          const m = o as T.Mesh;
          m.geometry.dispose();
          for (const mat of Array.isArray(m.material)
            ? m.material
            : [m.material])
            mat.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [
    slots.map((m) => [m?.id,m?.model,m?.profile].join("/")).join(","),
    retryModels,
    JSON.stringify(theme),
    modelUrl,
    themeChoice,
    sceneSpec?.environment.basePreset,
  ]);
  useEffect(() => {
    stageCue.current(showScene, showRestore);
  }, [showScene, showRestore, retryModels, marsDome]);

  return (
    <>
      <div className="room" ref={host} />
      {brainstorm && <div ref={ideaTitle} className="idea-tooltip" role="tooltip" hidden />}
      {!cleanShot && <div className="camera-tools">
        <span>拖动旋转 · 滚轮缩放</span>
        {brainstorm && (
          <button type="button" className="brainstorm-toggle" aria-label="头脑风暴"
            aria-pressed={brainstorm.enabled} onClick={brainstorm.toggle}
            title={brainstorm.enabled ? "悬停查看标题，点击阅读灵感。再次点击关闭" : "在讨论空间中展开灵感"}>
            ✧ 头脑风暴{brainstorm.ideas.some((idea) => idea.demo) && " · 演示"}
          </button>
        )}
        {marsDome && (
          <>
            <button
              aria-keyshortcuts="B"
              disabled={construction === "building" || construction === "removing"}
              onClick={() => buildToggle.current()}
            >
              {constructionLabels[construction]}
            </button>
            <button
              aria-label="穹顶智能调光"
              aria-keyshortcuts="G"
              aria-pressed={glassShaded}
              disabled={construction !== "built"}
              onClick={() => glassToggle.current()}
            >
              {glassShaded ? "关闭调光" : "穹顶智能调光"}
            </button>
          </>
        )}
        <button aria-label="视角复位" onClick={() => resetCamera.current()}>
          ↺ 视角复位
        </button>
      </div>}
    </>
  );
}

function layoutBubbles(panels:{el:HTMLElement;x:number;y:number;priority:number}[], width:number,height:number,headLimit:number) {
  if(!panels.length)return;
  const occupied:{left:number;right:number}[]=[];
  const gap=8;
  const size=Math.min(320, Math.floor((width-gap)/panels.length)-gap);
  const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(x,hi));
  // 按优先级选距锚点最近的空区间。可同时容纳多张卡时给其余卡片留位。
  const ordered=[...panels].sort((a,b)=>a.x-b.x);
  for(const panel of panels.sort((a,b)=>b.priority-a.priority)){
    const {el,x,y,priority}=panel;
    const rank=ordered.indexOf(panel);
    const w=Math.min(width-2*gap,Math.max(228,size));
    const target=x-w/2;
    const min=gap+rank*(w+gap), max=width-(panels.length-rank)*(w+gap);
    const candidates=[clamp(target,min,max),clamp(target,gap,width-w-gap),...occupied.flatMap(r=>[r.left-w-gap,r.right+gap])];
    const left=candidates.find(n=>n>=gap&&n+w<=width-gap&&!occupied.some(r=>n<r.right+gap&&n+w+gap>r.left));
    const hidden=left===undefined&&priority===1;
    el.style.visibility=hidden?"hidden":"visible";
    if(hidden) continue;
    const actual=left??clamp(target,gap,width-w-gap);
    occupied.push({left:actual,right:actual+w});
    const bottom=Math.max(150,Math.min(Math.min(y,headLimit) - 12,height-12));
    el.style.left=actual+"px";
    el.style.width=w+"px";
    el.style.bottom=height-bottom+"px";
    el.style.setProperty("--tip",clamp(x-actual,16,w-16)+"px");
    el.style.setProperty("--available",Math.max(126,bottom-88)+"px");
  }
}
