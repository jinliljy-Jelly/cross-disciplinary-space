import type { Cue } from "../teaching/cues";

// 演示过程只驱动气泡。最后一个动作结束后才提交台词。
type Action =
  | "pressRecord"
  | "recording"
  | "pressStop"
  | "transcribing"
  | "composer"
  | "pressAgent"
  | "generating"
  | "draft"
  | "pressConfirm";
type Step = [phase: Action, duration: number];

export function rehearsal(cue: Cue, action: "record" | "agent") {
  const steps: Step[] =
    action === "record"
      ? [
          ["pressRecord", 200],
          ["recording", Math.min(6000, Math.max(2500, cue.text.length * 130))],
          ["pressStop", 200],
          ["transcribing", 800],
        ]
      : [
          ["composer", 800],
          ["pressAgent", 200],
          ["generating", 1200],
          ["draft", 1500],
          ["pressConfirm", 200],
        ];
  return { cue, action, steps, index: 0, elapsed: 0, started: 0, recorded: 0 };
}

export type Rehearsal = ReturnType<typeof rehearsal>;
export type RehearsalPhase = Action;

export function elapsedMs(run: Rehearsal) {
  return run.elapsed + (run.started ? performance.now() - run.started : 0);
}
