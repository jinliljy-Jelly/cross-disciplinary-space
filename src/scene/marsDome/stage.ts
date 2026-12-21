// 舞台配置：把人物站位、身高/朝向、点击/名牌/气泡锚点、相机与渲染参数从 Room 中抽出。
// 教室与火星科研穹顶共用同一套 DISCUSSION_STAGE_DATA（桌子尺寸按此数据构建）；
// 火星仅保留曝光/像素比/far 等渲染差异，外围穹顶通过整体缩放适配该舞台尺度。
export interface StageSeat {
  position: [number, number, number];
  yaw: number;
  targetHeight: number;
  scale: number;
  labelY: number;
  bubbleY: number;
  lookClamp: number;
}

export interface StageConfig {
  id: string;
  floorY: number;
  seats: StageSeat[];
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    fov: number;
    near: number;
    far: number;
  };
  controls: {
    minDistance: number;
    maxDistance: number;
    minPolarAngle: number;
    maxPolarAngle: number;
    dampingFactor: number;
  };
  exposure: number;
  pixelRatioCap: number;
}

// 共享讨论舞台数据：教室、火星穹顶与 AI 组合场景的唯一数据源。
// 调整站位/桌子/相机/保护区/热区只改这一个对象，全部场景同时生效。
// 供 Room、builder、服务端提示词复用。
export const DISCUSSION_STAGE_DATA = {
  floorY: 0,
  // 四人统一身高 2.55（前后排等高）。
  // 矩形桌：桌面 4.8×0.14×1.55，中心 (0,1.08,0.65)，顶面 1.15；腿 x=±2.05, z=0.12/1.18。
  // 桌长缩短到 4.8，使桌沿离前排人物（±3）更远。
  table: {
    top: {
      size: [4.8, 0.14, 1.55] as [number, number, number],
      position: [0, 1.08, 0.65] as [number, number, number],
    },
    // 桌沿装饰板
    trim: {
      size: [4.82, 0.055, 1.58] as [number, number, number],
      y: 1.005,
    },
    legs: {
      size: [0.1, 1, 0.1] as [number, number, number],
      y: 0.5,
      xs: [-2.05, 2.05],
      zs: [0.12, 1.18],
    },
    topY: 1.15,
  },
  seats: [
    { position: [-3, 0, 1.25] as [number, number, number], yaw: 0, targetHeight: 2.55, scale: 1, labelY: -0.25, bubbleY: 3.2, lookClamp: 0.62 },
    { position: [-1.55, 0, -0.85] as [number, number, number], yaw: 0, targetHeight: 2.55, scale: 1, labelY: -0.25, bubbleY: 3.2, lookClamp: 0.62 },
    { position: [1.55, 0, -0.85] as [number, number, number], yaw: 0, targetHeight: 2.55, scale: 1, labelY: -0.25, bubbleY: 3.2, lookClamp: 0.62 },
    { position: [3, 0, 1.25] as [number, number, number], yaw: 0, targetHeight: 2.55, scale: 1, labelY: -0.25, bubbleY: 3.2, lookClamp: 0.62 },
  ],
  camera: {
    position: [0, 3.5, 14] as [number, number, number],
    target: [0, 1.9, 0] as [number, number, number],
    fov: 36,
    near: 0.1,
  },
  controls: {
    minDistance: 6,
    maxDistance: 14.5,
    minPolarAngle: 0.35,
    maxPolarAngle: Math.PI / 2 - 0.04,
    dampingFactor: 0.08,
  },
  // AI 生成叠加场景（basePreset）中核心物体落点。
  core: { y: 1.2, z: 0.75 },
  // AI 生成时的讨论区保护区（不可被物体占用）。
  protectedBox: {
    min: [-4.1, 0.13, -2] as [number, number, number],
    max: [4.1, 3.6, 2.8] as [number, number, number],
  },
  // 人物点击热区尺寸。
  hotspot: { size: [0.65, 0.05, 0.5] as [number, number, number] },
  // 视线校验目标高度（builder avatarTargets 使用）。
  gazeY: 1.7,
};

export const LEGACY_STAGE: StageConfig = {
  id: "legacy",
  floorY: DISCUSSION_STAGE_DATA.floorY,
  seats: DISCUSSION_STAGE_DATA.seats,
  camera: { ...DISCUSSION_STAGE_DATA.camera, far: 80 },
  controls: DISCUSSION_STAGE_DATA.controls,
  exposure: 1.3,
  pixelRatioCap: 1.8,
};

// 火星穹顶：舞台与教室完全一致（相机已按穹顶调定）；
// far 放大到 6000 以保留火星天空球与远山。
export const MARS_DOME_STAGE: StageConfig = {
  id: "mars-dome",
  floorY: DISCUSSION_STAGE_DATA.floorY,
  seats: DISCUSSION_STAGE_DATA.seats,
  camera: { ...DISCUSSION_STAGE_DATA.camera, far: 6000 },
  controls: DISCUSSION_STAGE_DATA.controls,
  exposure: 1.0,
  pixelRatioCap: 2,
};

// 穹顶建筑整体缩放：教室桌宽 5.2 / 原穹顶桌宽 3.0 ≈ 1.73，取 1.75，
// 使穹顶内人物/桌子的相对空间感与参考项目一致。
export const DOME_SCALE = 1.75;
