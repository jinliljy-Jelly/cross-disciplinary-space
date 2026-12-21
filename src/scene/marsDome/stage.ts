// 舞台配置：把人物站位、身高/朝向、点击/名牌/气泡锚点、相机与渲染参数从 Room 中抽出。
// classroom/mars 使用与现状完全一致的默认值；火星科研穹顶使用参考项目参数。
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

export const LEGACY_STAGE: StageConfig = {
  id: "legacy",
  floorY: 0,
  seats: [
    {
      position: [-3, 0, 1.25],
      yaw: 0,
      targetHeight: 2.55,
      scale: 1,
      labelY: -0.25,
      bubbleY: 3.2,
      lookClamp: 0.25,
    },
    {
      position: [-1.55, 0, -0.85],
      yaw: 0,
      targetHeight: 2.25,
      scale: 1,
      labelY: -0.25,
      bubbleY: 3.2,
      lookClamp: 0.25,
    },
    {
      position: [1.55, 0, -0.85],
      yaw: 0,
      targetHeight: 2.25,
      scale: 1,
      labelY: -0.25,
      bubbleY: 3.2,
      lookClamp: 0.25,
    },
    {
      position: [3, 0, 1.25],
      yaw: 0,
      targetHeight: 2.55,
      scale: 1,
      labelY: -0.25,
      bubbleY: 3.2,
      lookClamp: 0.25,
    },
  ],
  camera: {
    position: [0, 4.3, 13.8],
    target: [0, 1.6, 0],
    fov: 36,
    near: 0.1,
    far: 80,
  },
  controls: {
    minDistance: 6,
    maxDistance: 20,
    minPolarAngle: 0.35,
    maxPolarAngle: Math.PI / 2 - 0.04,
    dampingFactor: 0.08,
  },
  exposure: 1.3,
  pixelRatioCap: 1.8,
};

const FLOOR_Y = 0.315;
const domeSeat = (
  x: number,
  z: number,
  yaw: number,
  targetHeight: number,
  scale = 1,
): StageSeat => ({
  position: [x, FLOOR_Y, z],
  yaw,
  targetHeight,
  scale,
  labelY: 0.02,
  bubbleY: FLOOR_Y + 1.32 * scale + 0.45,
  lookClamp: 0.62,
});

export const MARS_DOME_STAGE: StageConfig = {
  id: "mars-dome",
  floorY: FLOOR_Y,
  // 前排两位院士移到椭圆桌长轴两端（z=0），与桌子最长中心线重合；
  // 后排两位学生仍在桌子后方。四人统一到相同的绝对模型高度（1.48m、scale 1）。
  seats: [
    domeSeat(-2.0, 0, 0.35, 1.48),
    domeSeat(-0.8, -1.9, 0.14, 1.48),
    domeSeat(0.8, -1.9, -0.14, 1.48),
    domeSeat(2.0, 0, -0.35, 1.48),
  ],
  camera: {
    position: [0, 1.62, 6.15],
    target: [0, 0.95, -0.7],
    fov: 52,
    near: 0.1,
    far: 6000,
  },
  controls: {
    minDistance: 1.6,
    maxDistance: 13,
    minPolarAngle: Math.PI * 0.1,
    maxPolarAngle: Math.PI * 0.495,
    dampingFactor: 0.06,
  },
  exposure: 1.0,
  pixelRatioCap: 2,
};
