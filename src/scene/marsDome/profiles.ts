import type { CharacterProfile } from "../../avatar/character";

// 参考项目 characters/config.js 的运行时 profile（与 GLB 资产配套）。
// 主应用四个共享模型与该参考项目 GLB 逐字节一致，因此在「火星科研穹顶」舞台
// 使用同一组 profile 可复现参考项目的站姿与朝向；其他预设仍使用各自的 profile JSON。
const A_TYPE: CharacterProfile = {
  rotationY: -90,
  restPose: {
    RightArm: { axis: "x", degrees: 63 },
    RightForeArm: { axis: "x", degrees: 4 },
    LeftArm: { axis: "x", degrees: -63 },
    LeftForeArm: { axis: "x", degrees: -4 },
  },
  joints: {
    neck: { bone: "mixamorigNeck", axis: "z", degrees: -3 },
    head: { bone: "mixamorigHead", axis: "z", degrees: -12 },
    rightShoulder: { bone: "mixamorigRightShoulder", axis: "x", degrees: -4 },
    rightUpperArm: { bone: "mixamorigRightArm", axis: "x", degrees: -95 },
    rightForeArm: { bone: "mixamorigRightForeArm", axis: "z", degrees: 2 },
  },
};

const B_TYPE: CharacterProfile = {
  rotationY: -90,
  restPose: {
    RightArm: { axis: "x", degrees: -65 },
    LeftArm: { axis: "x", degrees: -65 },
  },
  joints: {
    neck: { bone: "mixamorigNeck", axis: "z", degrees: -3 },
    head: { bone: "mixamorigHead", axis: "z", degrees: -12 },
    rightShoulder: { bone: "mixamorigRightShoulder", axis: "x", degrees: -4 },
    rightUpperArm: { bone: "mixamorigRightArm", axis: "x", degrees: 95 },
    rightForeArm: { bone: "mixamorigRightForeArm", axis: "x", degrees: 0 },
  },
};

const BY_MODEL: Record<string, CharacterProfile> = {
  character: A_TYPE,
  "stu-character-a": A_TYPE,
  "stu-character-b": B_TYPE,
  "character-b": B_TYPE,
};

/** 按主应用模型名（Member.model）返回参考实现的运行时 profile。 */
export function marsDomeProfile(model: string): CharacterProfile | undefined {
  return BY_MODEL[model];
}
