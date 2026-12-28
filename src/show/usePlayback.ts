import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { Message, Project } from "../contracts";
import { frames, materials } from "./ideas";
import { useBrainstorm } from "../brainstorm/useBrainstorm";
import { cues } from "../showData";
import { sceneAt } from "../teaching/cues";
import { useDiscussion } from "./useDiscussion";
import { useStageUI } from "./Roles";

export function usePlayback(p: Project, loading: boolean) {
  const [clean, setClean] = useState(false);
  const [manual, setManual] = useState(false);
  const [sceneReady, setSceneReady] = useState(true);
  const [transition, setTransition] = useState<Message | null>(null);
  // 特写期间仍接收真人发言，等镜头完成后再从队列播放。
  const [override, setOverride] = useState<boolean>();
  const d = useDiscussion(p, loading, !sceneReady || !!transition, onEnded);
  const active =
    d.playing?.author.id ??
    d.turn?.memberId ??
    d.running?.member.id ??
    d.awaitingVoice;
  const ui = useStageUI(
    p,
    p.slots.findIndex((m) => m?.id === active),
    false,
  );
  const editingAtEnd = d.n === cues.length && !!ui.editing;
  const { n, restore } = d;
  const frame = frames.find((f) => f.at === n && f.feature);
  const automatic = n >= frames[0].at;
  const enabled = override ?? (!manual && automatic);
  const ideas = useMemo(() => materials(p, n), [p.messages, p.slots, n]);
  const board = useBrainstorm(p, [], ui.reading, d.paused, {
    ideas,
    enabled,
    toggle() {
      setTransition(null);
      setOverride(!enabled);
    },
  });

  function onEnded(message: Message) {
    const cue = message.scriptCue;
    if (!cue) return;
    if (cue === cues.length || (!manual && enabled && frame)) {
      setTransition(message);
    }
  }

  // 场控定位、重开和刷新只恢复当前段落的目标状态，不重播前面的特写。
  useLayoutEffect(() => {
    setTransition(null);
    setManual(false);
    setOverride(undefined);
    ui.clear();
  }, [restore, p.id, p.activeTopicId]);

  useLayoutEffect(() => {
    if (!manual) setOverride(undefined);
    if (ui.reading.card?.idea) ui.reading.close();
  }, [n, manual]);

  useLayoutEffect(() => {
    const speaker = d.playing?.author.id;
    if (!speaker) return;
    if (ui.opened === speaker) ui.setOpened("");
    if (ui.editing === speaker) ui.setEditing("");
  }, [d.playing?.id]);

  // 和点人物共用打开状态，允许用 × 收起，再点人物恢复原草稿。
  useLayoutEffect(() => {
    if (d.awaitingVoice) ui.setOpened(d.awaitingVoice);
  }, [d.awaitingVoice, restore, d.mode]);

  const feature =
    transition && frame && enabled
      ? ideas.find((idea) => idea.id === frame.id)
      : undefined;

  useLayoutEffect(() => {
    if (!transition || transition.scriptCue !== n) return;
    if (transition.scriptCue === cues.length) {
      // 先释放输入框，避免最后一条真人发言占着阅读面板。
      if (editingAtEnd) {
        ui.clear();
        return;
      }
      ui.reading.pin("dog");
      setTransition(null);
      return;
    }
    ui.clear();
    const timer = window.setTimeout(() => setTransition(null), 4000);
    return () => window.clearTimeout(timer);
  }, [transition, restore, n, editingAtEnd]);

  function closeDetail() {
    if (feature) setTransition(null);
    ui.reading.close();
  }
  const brainstorm = feature
    ? { ...board, selected: feature, open: () => {} }
    : board;

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.repeat ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        (e.target instanceof Element &&
          e.target.closest("input, textarea, select, [contenteditable=true]"))
      )
        return;
      switch (e.key.toLowerCase()) {
        case "h":
          setClean((v) => !v);
          break;
        case "d":
          if (!clean || e.shiftKey) return;
          d.readLine();
          break;
        case "i":
          board.toggle();
          break;
        case " ":
          d.hold(!d.held);
          break;
        case "escape":
          if (feature) closeDetail();
          else return;
          break;
        default:
          return;
      }
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return {
    d,
    ui,
    clean,
    setClean,
    manual,
    setManual,
    brainstorm,
    closeDetail,
    scene: manual ? undefined : sceneAt(n),
    setSceneReady,
  };
}
