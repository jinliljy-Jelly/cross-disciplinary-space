import { useMemo, useRef, useState } from "react";
import { offlineReply } from "../ai";
import type { LibraryRecord, Message, Project } from "../contracts";
import type { Reading } from "../useReading";
import { demoIdeas, ideasFor, isMars, type Inspiration } from "./content";

// 兼容旧项目中保存的预写开场。只用离线函数比对，不生成新发言。
function sampleOpening(p: Project, m: Message) {
  if (m.source !== "agent" || m.replyTo || m.reference) return;
  const input = {
    member: m.author, topic: p.topic, text: "", messages: [],
    explain: false, discipline: m.author.discipline,
  };
  if (m.text === offlineReply(input, true)) return "dome";
  if (m.text === offlineReply(input)) return "dog";
}

// commitTurn 在轮到播放时才写入 messages，未确认的草稿和排队发言不进入空间。
function collectIdeas(p: Project, library: LibraryRecord[]) {
  const recent = new Map<string, Inspiration>();
  const mars = isMars(p) && !/机器狗|小狗/.test(p.topic);
  let onlySamples = true;
  for (const message of p.messages.slice(-24).reverse()) {
    if (!p.slots.some((m) => m?.id === message.author.id)) continue;
    const sample = sampleOpening(p, message);
    if (!sample) onlySamples = false;
    if (mars && sample === "dog" && /耳朵|小狗/.test(message.text)) continue;
    for (const idea of ideasFor(p, message, library)) {
      if (!recent.has(idea.id)) recent.set(idea.id, idea);
      if (recent.size === 12) return [...recent.values()];
    }
  }
  if (!recent.size) return demoIdeas(p, library);
  // 只有示例开场时，用案例及成员经历补齐演示。自主发言后只展示实际讨论匹配。
  if (onlySamples && recent.size < 9) {
    for (const idea of demoIdeas(p, library)) {
      if (!recent.has(idea.id)) recent.set(idea.id, idea);
      if (recent.size >= 9) break;
    }
  }
  return [...recent.values()];
}

export function useBrainstorm(
  p: Project | undefined,
  library: LibraryRecord[],
  reading: Reading,
  paused: boolean,
  script?: { enabled: boolean; ideas: Inspiration[]; toggle: () => void },
) {
  const [freeMode, setEnabled] = useState(false);
  const enabled = script?.enabled ?? freeMode;
  const scripted = script?.ideas;
  const ideas = useMemo(
    () => scripted ?? (enabled && p ? collectIdeas(p, library) : []),
    [enabled, scripted, p?.id, p?.activeTopicId, p?.name, p?.topic, p?.messages, p?.slots,
      p?.themeChoice, p?.themeConfig, p?.sceneSpec, library],
  );
  const panelRef = useRef<HTMLElement>(null);
  const selected = reading.card?.idea;
  return {
    enabled, paused, panelRef, scripted: !!script,
    context: JSON.stringify([p?.id, p?.activeTopicId ?? "initial"]),
    ideas,
    selected,
    toggle() {
      if (selected) reading.close();
      if (script) script.toggle();
      else setEnabled((v) => !v);
    },
    open(idea: Inspiration) {
      reading.pin("idea:" + idea.id, idea);
    },
  };
}

export type Brainstorm = ReturnType<typeof useBrainstorm>;
