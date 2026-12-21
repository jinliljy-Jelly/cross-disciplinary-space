// 角色配置：人物资产解耦（P1.5）。
// 每个角色一份独立配置 —— 未来替换 GLB 模型时，只需把 modelType 改为 'gltf'
// 并填写 modelPath，场景 / 事件 / 时间轴逻辑零修改。
//
// modelType: 'procedural'（当前程序化模型）| 'gltf'（Blender 导出的 GLB）
// modelPath: gltf 模型路径（相对项目根，如 '/assets/characters/student_01.glb'）
// appearance 段仅被 ProceduralCharacterAdapter 使用，GLB 模型自带外观时忽略。

// 现实桌面机器人 ↔ 数字分身映射：最后一位接入的院士。
// 对应 character.join 事件（source: desktop_robot）的 characterId。
// 若现实侧更换接入顺序，仅需修改此处，虚拟时间轴零改动。
export const LAST_JOINING_SCHOLAR_ID = 'academician_01'; // 聂院士

export const ASSETS_DIR = './assets/characters';

// 讨论区地面标高（与 architecture.js 讨论台阶面一致）
export const FLOOR_Y = 0.315;

export const CHARACTER_CONFIGS = [
  {
    id: 'student_01',
    name: '学生 A',
    role: '项目成员',
    modelType: 'gltf',
    modelPath: '/assets/characters/student_01.glb',
    profile: {
      rotationY: -90,
      restPose: {
        RightArm: { axis: 'x', degrees: 63 },
        RightForeArm: { axis: 'x', degrees: 4 },
        LeftArm: { axis: 'x', degrees: -63 },
        LeftForeArm: { axis: 'x', degrees: -4 },
      },
      joints: {
        neck: { bone: 'mixamorigNeck', axis: 'z', degrees: -3 },
        head: { bone: 'mixamorigHead', axis: 'z', degrees: -12 },
        rightShoulder: { bone: 'mixamorigRightShoulder', axis: 'x', degrees: -4 },
        rightUpperArm: { bone: 'mixamorigRightArm', axis: 'x', degrees: -95 },
        rightForeArm: { bone: 'mixamorigRightForeArm', axis: 'z', degrees: 2 },
      },
    },
    targetHeight: 1.36,
    initialPosition: { x: -0.8, z: -1.9 },
    initialRotation: 0.14,
    scale: 1.0,
    initialAction: 'idle',
  },
  {
    id: 'student_02',
    name: '学生 B',
    role: '项目成员',
    modelType: 'gltf',
    modelPath: '/assets/characters/student_02.glb',
    profile: {
      rotationY: -90,
      restPose: {
        RightArm: { axis: 'x', degrees: -65 },
        LeftArm: { axis: 'x', degrees: -65 },
      },
      joints: {
        neck: { bone: 'mixamorigNeck', axis: 'z', degrees: -3 },
        head: { bone: 'mixamorigHead', axis: 'z', degrees: -12 },
        rightShoulder: { bone: 'mixamorigRightShoulder', axis: 'x', degrees: -4 },
        rightUpperArm: { bone: 'mixamorigRightArm', axis: 'x', degrees: 95 },
        rightForeArm: { bone: 'mixamorigRightForeArm', axis: 'x', degrees: 0 },
      },
    },
    targetHeight: 1.34,
    initialPosition: { x: 0.8, z: -1.9 },
    initialRotation: -0.14,
    scale: 1.0,
    initialAction: 'idle',
  },
  {
    id: 'academician_01',
    name: '聂院士',
    role: '土木工程院士',
    modelType: 'gltf',
    modelPath: '/assets/characters/academician_01.glb',
    profile: {
      rotationY: -90,
      restPose: {
        RightArm: { axis: 'x', degrees: 63 },
        RightForeArm: { axis: 'x', degrees: 4 },
        LeftArm: { axis: 'x', degrees: -63 },
        LeftForeArm: { axis: 'x', degrees: -4 },
      },
      joints: {
        neck: { bone: 'mixamorigNeck', axis: 'z', degrees: -3 },
        head: { bone: 'mixamorigHead', axis: 'z', degrees: -12 },
        rightShoulder: { bone: 'mixamorigRightShoulder', axis: 'x', degrees: -4 },
        rightUpperArm: { bone: 'mixamorigRightArm', axis: 'x', degrees: -95 },
        rightForeArm: { bone: 'mixamorigRightForeArm', axis: 'z', degrees: 2 },
      },
    },
    targetHeight: 1.45,
    initialPosition: { x: -1.6, z: 1.4 },
    initialRotation: 0.35,
    scale: 1.0,
    initialAction: 'idle',
  },
  {
    id: 'academician_02',
    name: '庄院士',
    role: '建筑学院士',
    modelType: 'gltf',
    modelPath: '/assets/characters/academician_02.glb',
    profile: {
      rotationY: -90,
      restPose: {
        RightArm: { axis: 'x', degrees: -65 },
        LeftArm: { axis: 'x', degrees: -65 },
      },
      joints: {
        neck: { bone: 'mixamorigNeck', axis: 'z', degrees: -3 },
        head: { bone: 'mixamorigHead', axis: 'z', degrees: -12 },
        rightShoulder: { bone: 'mixamorigRightShoulder', axis: 'x', degrees: -4 },
        rightUpperArm: { bone: 'mixamorigRightArm', axis: 'x', degrees: 95 },
        rightForeArm: { bone: 'mixamorigRightForeArm', axis: 'x', degrees: 0 },
      },
    },
    targetHeight: 1.48,
    initialPosition: { x: 1.6, z: 1.4 },
    initialRotation: -0.35,
    scale: 1.02,
    initialAction: 'idle',
  },
];
