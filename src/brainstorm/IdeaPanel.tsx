import { type Ref, useLayoutEffect, useRef, useState } from "react";
import { drawIdea } from "./art";
import type { Inspiration } from "./content";
import "./ideas.css";

function sourceLink(url?: string) {
  if (!url) return;
  try {
    const link = new URL(url);
    if (link.protocol === "https:" || link.protocol === "http:") return link.href;
  } catch {
    // 旧引用中的链接无效时仍显示来源名称。
  }
}

function Artwork({ idea }: { idea: Inspiration }) {
  const [failed, setFailed] = useState(false);
  const art = useRef<HTMLDivElement>(null);
  const photo = !failed && idea.photo;
  const creditLink = sourceLink(idea.photoSource);
  useLayoutEffect(() => {
    if (art.current) art.current.replaceChildren(drawIdea(idea));
  }, [idea, photo]);

  return (
    <figure>
      {photo ? (
        <>
          <img
            src={import.meta.env.BASE_URL + photo}
            alt={idea.title}
            onError={() => setFailed(true)}
          />
          {idea.credit && (
            <figcaption>
              {creditLink ? (
                <a href={creditLink} target="_blank" rel="noreferrer">{idea.credit} ↗</a>
              ) : idea.credit}
            </figcaption>
          )}
        </>
      ) : (
        <>
          <div className="idea-sketch" ref={art} aria-hidden="true" />
          <figcaption>灵感示意图</figcaption>
        </>
      )}
    </figure>
  );
}

export function IdeaPanel({ idea, onClose, panelRef }: {
  idea: Inspiration;
  onClose: () => void;
  panelRef: Ref<HTMLElement>;
}) {
  const href = sourceLink(idea.url);
  return (
    <aside ref={panelRef} className="role-profile idea-panel" aria-label={idea.title+"详情"} data-reading="visible">
      <div className="reading-header">
        <small>✧ {idea.kind} · {idea.author}{idea.demo && " · 演示"}</small>
        <button type="button" aria-label="关闭详情" onClick={onClose}>×</button>
      </div>
      <div className="idea-content" key={idea.id}>
        <h2>{idea.title}</h2>
        <Artwork idea={idea} />
        <p>{idea.body}</p>
        {idea.insight && (
          <section>
            <h3>与当前问题的联系</h3>
            <p>{idea.insight}</p>
          </section>
        )}
        {idea.quote && idea.quote !== idea.body && (
          <details>
            <summary>查看{idea.author}的发言原文</summary>
            <blockquote>{idea.quote}</blockquote>
          </details>
        )}
        {(href || idea.source) && (
          <footer>
            <span>来源</span>
            {href ? (
              <a href={href} target="_blank" rel="noreferrer">{idea.source || "查看原文"} ↗</a>
            ) : idea.source}
          </footer>
        )}
      </div>
    </aside>
  );
}
