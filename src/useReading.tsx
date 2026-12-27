import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Inspiration } from "./brainstorm/content";

export const readingTimes = {
  open: 300, close: 1500, resume: 500, fadeIn: 160, fadeOut: 180,
};

type Drawer = "records";
type Card = { id: string; pinned: boolean; idea?: Inspiration };

export function useReading(
  context: string,
  speakerSlot: number,
  blocked: boolean,
  studentPanel: string,
) {
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const [focused, setFocused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const speaker = useRef(speakerSlot);
  speaker.current = speakerSlot;

  function close() {
    setDrawer(null);
    setCard(null);
    setTarget(null);
    setInside(false);
    setFocused(false);
    setLeaving(false);
  }

  useLayoutEffect(close, [context]);
  useLayoutEffect(() => {
    if (blocked) close();
  }, [blocked]);
  useLayoutEffect(() => {
    if (studentPanel) close();
  }, [studentPanel]);
  useEffect(() => {
    if (blocked || (!drawer && !card && !target)) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [blocked, drawer, card, target]);

  function openCard(id: string, pinned: boolean) {
    setCard({ id, pinned });
  }

  const conflict = card && !card.pinned && card.id === String(speakerSlot);
  useLayoutEffect(() => {
    if (conflict) close();
  }, [conflict]);

  // 相同目标的连续 pointermove 不重置计时。跨过其他模型时先保护正在阅读的卡片。
  const candidate = target === String(speakerSlot) ? null : target;
  useEffect(() => {
    if (blocked || drawer || studentPanel || card || !candidate) return;
    const timer = window.setTimeout(() => {
      if (candidate !== String(speaker.current)) openCard(candidate, false);
    }, readingTimes.open);
    return () => clearTimeout(timer);
  }, [blocked, drawer, studentPanel, card, candidate]);

  const away = !!card && !card.pinned && !inside && !focused && target !== card.id;
  useEffect(() => {
    if (!away) {
      setLeaving(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (leaving) {
        setCard(null);
        setLeaving(false);
      } else setLeaving(true);
    }, leaving ? readingTimes.fadeOut : readingTimes.close);
    return () => clearTimeout(timer);
  }, [away, leaving]);

  return {
    drawer, card, close,
    toggleDrawer(next: Drawer) {
      close();
      if (drawer !== next) setDrawer(next);
    },
    hover(id: string | null) {
      if (!blocked && !drawer && !studentPanel && !card?.pinned) setTarget(id);
    },
    pin(id: string, idea?: Inspiration) {
      if (blocked || studentPanel) return;
      if (card?.id === id && !idea) {
        setCard({ ...card, pinned: true });
        setLeaving(false);
      } else {
        close();
        setCard({ id, pinned: true, idea });
      }
    },
    togglePin() {
      if (!card) return;
      setTarget(null);
      setLeaving(false);
      setCard({ ...card, pinned: !card.pinned });
    },
    cardProps: {
      "data-reading": leaving && away ? "leaving" : "visible",
      onPointerEnter: () => setInside(true),
      onPointerLeave: () => setInside(false),
      onFocus: (e: React.FocusEvent<HTMLElement>) => setFocused(e.target.matches(":focus-visible")),
      onBlur: () => setFocused(false),
    },
  };
}

export type Reading = ReturnType<typeof useReading>;

export function ReadingHeader({ reading, label }: { reading: Reading; label: string }) {
  const pinned = !!reading.card?.pinned;
  return (
    <div className="reading-header">
      <small>{label}</small>
      <button type="button" aria-pressed={pinned} onClick={reading.togglePin}>
        {pinned ? "取消固定" : "固定"}
      </button>
      <button type="button" aria-label="关闭气泡" onClick={reading.close}>×</button>
    </div>
  );
}
