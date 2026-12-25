import React, { useLayoutEffect, useRef, useState } from "react";
import type { Citation } from "./contracts";
import { paginateSpeech, speechDuration, splitSpeech } from "./speech";

export interface Playback {
  explanation?: boolean;
  text: string;
  citations: Citation[];
  finish: () => void;
}

function measurePages(box: HTMLElement, parts: string[], height: number) {
  // 复用实际字体、间距和引用排版，测量副本在本次布局结束前移除。
  const probe = box.cloneNode(true) as HTMLElement;
  probe.style.cssText =
    "visibility:hidden;position:absolute;max-height:none;animation:none";
  box.parentElement!.append(probe);
  const body = probe.querySelector(".speech-body")!;
  const sources = probe.querySelector<HTMLElement>(".speech-citations");
  try {
    return paginateSpeech(parts, (blocks, last) => {
      if (sources) sources.hidden = !last;
      const paragraphs = blocks.map((text) => {
        const p = document.createElement("p");
        p.className = "speech-part";
        p.textContent = text;
        return p;
      });
      body.replaceChildren(...paragraphs);
      if (probe.getBoundingClientRect().height > height) return false;
      const lines = paragraphs.reduce((count, p) => {
        const css = getComputedStyle(p);
        const content =
          p.getBoundingClientRect().height -
          parseFloat(css.paddingTop) -
          parseFloat(css.paddingBottom);
        return count + Math.round(content / parseFloat(css.lineHeight));
      }, 0);
      return lines <= 7;
    });
  } finally {
    probe.remove();
  }
}

export function SpeechBubble({
  playback,
  slot,
  title,
  hidden,
}: {
  playback: Playback;
  slot: number;
  title: string;
  hidden: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({
    parts: [] as string[],
    index: 0,
    count: 0,
  });

  useLayoutEffect(() => {
    const el = box.current!;
    const space = el.parentElement!;
    const remaining = splitSpeech(playback.text);
    let index = 0;
    let timer: number;
    let previous = "";
    let leaving = false;
    function layout() {
      if (leaving) return;
      if (!remaining.length) return playback.finish();
      const pages = measurePages(
        el,
        remaining,
        space.getBoundingClientRect().height,
      );
      const parts = pages[0];
      const key = JSON.stringify(parts);
      setFrame({ parts, index, count: index + pages.length });
      if (key === previous) return;
      previous = key;
      el.scrollTop = 0;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (pages.length === 1) return playback.finish();
        leaving = true;
        el.classList.add("speech-leaving");
        timer = window.setTimeout(() => {
          leaving = false;
          el.classList.remove("speech-leaving");
          index++;
          previous = "";
          for (const part of parts) {
            if (part === remaining[0]) remaining.shift();
            else remaining[0] = remaining[0].slice(part.length);
          }
          layout();
        }, 100);
      }, speechDuration(parts));
    }
    // 镜头连续移动时，等投影稳定后再重排，避免每个动画帧都测量全文。
    let resizeTimer: number;
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      if (!previous) layout();
      else resizeTimer = window.setTimeout(layout, 80);
    });
    observer.observe(space);
    return () => {
      observer.disconnect();
      clearTimeout(resizeTimer);
      clearTimeout(timer);
      el.classList.remove("speech-leaving");
    };
  }, [playback]);

  return (
    <div
      className={"speech-slot speech-" + slot}
      style={{ visibility: hidden || !frame.count ? "hidden" : "visible" }}
    >
      <div className="speech" ref={box}>
        <div className="speech-heading">
          <small>{title}</small>
          <small className="speech-page">
            {frame.count > 1 && frame.index + 1 + "/" + frame.count}
          </small>
        </div>
        <div className="speech-body" key={frame.index}>
          {frame.parts.map((part, i) => (
            <p className="speech-part" key={i}>
              {part}
            </p>
          ))}
        </div>
        {playback.citations.length > 0 && (
          <div
            className="speech-citations"
            hidden={frame.index + 1 !== frame.count}
          >
            {playback.citations.slice(0, 2).map((c) =>
              c.url ? (
                <a key={c.id} href={c.url} target="_blank" rel="noreferrer">
                  📎 {c.displayTitle}
                </a>
              ) : (
                <span key={c.id}>📎 {c.displayTitle}</span>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
