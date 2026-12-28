import { createProject, type Project } from "./contracts";
import { parseScript } from "./teaching/cues";
import raw from "./teaching/mars.md?raw";
export const cues = parseScript(raw);
export function newShow(): Project {
  return {
    ...createProject("火星科研基地", raw.match(/项目讨论问题\*\*\s*(.+)/)![1]),
    themeChoice: "mars-dome",
    showStep: 0,
    opened: true,
    summary: {
      positions: [],
      consensus: "尚未达成共识",
      next: "讨论基地需要支持的活动",
    },
  };
}
export { minutes } from "./showMinutes";
