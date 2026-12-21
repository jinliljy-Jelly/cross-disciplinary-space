import { PROFILE_VIEWS, type ProfileView } from "./memberLibrary";
import { roster, type LibraryRecord } from "./contracts";

// P6：资料库面板——个人 Agent 四层身份卡 + 院士学术资料卡，与后台注入同一份数据
export function LibraryPanel({
  member,
  onSelect,
  onClose,
  library,
  activeMemberIds,
}: {
  member: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  library: LibraryRecord[];
  /** 当前项目在场成员（高亮提示） */
  activeMemberIds: string[];
}) {
  const view: ProfileView | undefined = PROFILE_VIEWS[member];
  const records = library
    .filter((x) => x.memberIds.includes(member))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return (
    <aside className="records library-panel" aria-label="成员资料库">
      <div className="panel-title">
        <h3>成员资料库</h3>
        <button onClick={onClose}>收起 ×</button>
      </div>
      <div className="library-tabs" role="tablist" aria-label="选择成员">
        {roster.map((m) => (
          <button
            key={m.id}
            role="tab"
            aria-selected={member === m.id}
            className={member === m.id ? "selected" : ""}
            onClick={() => onSelect(m.id)}
          >
            {m.name}
            {activeMemberIds.includes(m.id) ? " ●" : ""}
          </button>
        ))}
      </div>
      {!view ? (
        <p className="muted">当前成员暂无资料卡。</p>
      ) : view.kind === "personal" ? (
        <div className="library-card">
          <small className="muted">
            个人 Agent 四层资料卡 · {view.identityNote}
          </small>
          <label>L1 基础身份</label>
          <div className="tag-row">
            {view.education.map((x) => (
              <span key={x} className="tag">
                {x}
              </span>
            ))}
            {view.interests.map((x) => (
              <span key={x} className="tag">
                研究兴趣：{x}
              </span>
            ))}
          </div>
          <label>L2 专业技能</label>
          <div className="tag-row">
            {view.skills
              .filter((s) => !s.interest)
              .map((s) => (
                <span key={s.name} className="tag" title={s.note}>
                  {s.name}
                </span>
              ))}
          </div>
          <label>L3 项目经验</label>
          {view.projects.map((p) => (
            <article key={p.name} className="library-project">
              <b>{p.name}</b>
              <small>
                {p.type} · {p.intro}
              </small>
              <p>{p.content}</p>
              <small>个人参与：{p.myRole}</small>
              <small>可迁移经验（AI 归纳）：{p.transferable}</small>
            </article>
          ))}
          <label>L4 协作记忆（{records.length}）</label>
          {!records.length && (
            <p className="muted">暂无记录——讨论结束后点击「保存至资料库」沉淀成果。</p>
          )}
          {records.map((r) => (
            <article key={r.id} className="library-memory">
              <small>
                {r.projectName} · {r.savedAt.slice(0, 16).replace("T", " ")}
              </small>
              <p>
                <b>话题：</b>
                {r.topic}
              </p>
              {r.positions.slice(0, 3).map((x, i) => (
                <small key={i}>· {x}</small>
              ))}
              <small>
                <b>共识：</b>
                {r.consensus}
              </small>
              <small>
                <b>下一步：</b>
                {r.next}
              </small>
            </article>
          ))}
        </div>
      ) : (
        <div className="library-card">
          <small className="muted">{view.identityNote}</small>
          <label>学术身份</label>
          <p>{view.summary}</p>
          <div className="tag-row">
            {view.titles.slice(0, 4).map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </div>
          <label>核心知识与观点（{view.knowledge.length}）</label>
          {view.knowledge.slice(0, 8).map((k, i) => (
            <p key={i} className="library-knowledge">
              <small>[{k.tag}]</small> {k.text}
            </p>
          ))}
          <label>代表案例</label>
          {view.cases.slice(0, 3).map((c) => (
            <article key={c.name} className="library-project">
              <b>{c.name}</b>
              <p>{c.coreProblem}</p>
            </article>
          ))}
          <label>文献与来源（可展示）</label>
          {view.sources.slice(0, 6).map((s) =>
            s.url ? (
              <a key={s.displayTitle} href={s.url} target="_blank" rel="noreferrer" className="library-source">
                📄 {s.displayTitle}
              </a>
            ) : (
              <span key={s.displayTitle} className="library-source">
                📄 {s.displayTitle}
              </span>
            ),
          )}
          <label>学术成果著录（题录级，未读不作知识来源）</label>
          {view.publications.slice(0, 4).map((p) => (
            <small key={p.title} className="muted">
              {p.title}（{p.authors}
              {p.year ? "，" + p.year : ""}）· {p.readingScope}
            </small>
          ))}
        </div>
      )}
    </aside>
  );
}
