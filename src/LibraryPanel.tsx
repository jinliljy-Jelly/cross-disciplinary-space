import {teacherLabel} from "./teacherLabel";
import { ReadingHeader, type Reading } from "./useReading";
import { useState } from "react";
import { memoryFor } from "./memory";
import { PROFILE_VIEWS, type ProfileView } from "./memberLibrary";
import { roster, type LibraryRecord, type Project } from "./contracts";
import { useStore } from "./store";

export function LibraryPanel({
  member,
  slots,
  onSelect,
  reading,
}: {
  member: string;
  slots: Project["slots"];
  onSelect: (id: string) => void;
  reading: Reading;
}) {
  const library = useStore((s) => s.library);
  const view: ProfileView | undefined = PROFILE_VIEWS[member];
  const interests = view?.kind === "personal"
    ? new Set([...view.interests, ...view.skills.filter((s) => s.interest).map((s) => s.name)])
    : [];
  const records = library
    .filter((x) => x.memberIds.includes(member))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return (
    <aside
      className="role-profile"
      aria-label={(view?.name ?? "成员") + "资料"}
      {...reading.cardProps}
    >
      <ReadingHeader reading={reading} label={view?.kind === "personal" ? "学生资料 · 可手动发言" : "专家资料 · AI 回应"} />
      <div className="library-tabs" role="group" aria-label="选择成员">
        {roster.map((m) => (
          <button
            key={m.id}
            aria-pressed={member === m.id}
            className={member === m.id ? "selected" : ""}
            onClick={() => onSelect(m.id)}
          >
            {m.name}
            {slots.some((slot) => slot?.id === m.id) ? " ●" : ""}
          </button>
        ))}
      </div>
      <div className="library-card" key={member}>
        {!view ? (
          <p className="muted">当前成员暂无资料卡。</p>
        ) : (
          <div className="library-heading">
            <h2>{view.name}</h2>
            <span>{view.discipline} · {view.kind === "personal" ? "同学" : "导师"}</span>
          </div>
        )}
        {view?.kind === "personal" && (
          <>
            <h3>L1 基础身份</h3>
            <div className="tag-row">
              {view.education.map((x) => (
                <span key={x} className="tag">
                  {x}
                </span>
              ))}
              {[...interests].map((x) => (
                <span key={x} className="tag">
                  研究兴趣：{x}
                </span>
              ))}
            </div>
            <h3>L2 专业技能</h3>
            <div className="tag-row">
              {view.skills
                .filter((s) => !s.interest)
                .map((s) => (
                  <span key={s.name} className="tag" title={s.note}>
                    {s.name}
                  </span>
                ))}
            </div>
            <h3>L3 项目经验</h3>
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
            <h3>L4 协作记忆（{records.length}）</h3>
            {!records.length && (
              <p className="muted">暂无记录。点击会议摘要中的「保存至资料库」即可添加协作记忆。</p>
            )}
            <MemoryList records={records} member={member} />
          </>
        )}
        {view?.kind === "academician" && (
          <>
            <small className="muted">{view.identityNote}</small>
            <h3>L1 学术身份</h3>
            <p>{view.summary}</p>
            <div className="tag-row">
              {view.titles.slice(0, 4).map((t) => (
                <span key={t} className="tag">
                  {t}
                </span>
              ))}
            </div>
            <h3>L2 研究方向与观点（{view.knowledge.length}）</h3>
            <div className="tag-row">
              {view.directions.map((t) => <span className="tag" key={t}>{t}</span>)}
            </div>
            {view.knowledge.slice(0, 8).map((k, i) => (
              <p key={i} className="library-knowledge">
                <small>[{k.tag}]</small> {k.text}
              </p>
            ))}
            <h3>L3 代表案例</h3>
            {view.cases.slice(0, 3).map((c) => (
              <article key={c.name} className="library-project">
                <b>{c.name}</b>
                <p>{c.coreProblem}</p>
              </article>
            ))}
            <h3>L4 文献与来源</h3>
            {view.sources.slice(0, 6).map((s) =>
              s.url ? (
                <a key={s.displayTitle} href={s.url} target="_blank" rel="noreferrer" className="library-source">
                  📄 {teacherLabel(s.displayTitle)}
                </a>
              ) : (
                <span key={s.displayTitle} className="library-source">
                  📄 {teacherLabel(s.displayTitle)}
                </span>
              ),
            )}
            <h4>学术成果著录（题录级，未读不作知识来源）</h4>
            {view.publications.slice(0, 4).map((p) => (
              <small key={p.title} className="muted">
                {p.title}（{p.authors}
                {p.year ? "，" + p.year : ""}）· {p.readingScope}
              </small>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}

function MemoryList({ records, member }: { records: LibraryRecord[]; member: string }) {
  const [all, setAll] = useState(false);
  return <>
    {(all ? records : records.slice(0, 3)).map(r => {
      const preview = memoryFor(r, member);
      const date = new Date(r.savedAt);
      return <article key={r.id} className="library-memory">
        <div className="memory-title">
          <strong>{r.projectName}</strong>
          <time dateTime={r.savedAt} title={date.toLocaleString("zh-CN")}>
            {date.toLocaleDateString("zh-CN", {month:"short", day:"numeric"})}
          </time>
        </div>
        <p><b>讨论主题</b>{preview.topic}</p>
        <p><b>协作共识</b>{preview.consensus}</p>
        <p className="memory-task"><b>我的任务</b>{preview.task || "暂未明确个人任务"}</p>
        {preview.tags.length > 0 && <div className="tag-row">
          {preview.tags.map(tag => <span className="tag" key={tag}>{tag}</span>)}
        </div>}
        <details>
          <summary><span>查看完整记忆</span><span>收起完整记忆</span></summary>
          <p><b>讨论问题</b>{r.topic}</p>
          <p><b>参与成员</b>{r.participants.join("、")}</p>
          <strong>成员观点</strong>
          <ul>{r.positions.map((x,i) => <li key={i}>{x}</li>)}</ul>
          <p><b>完整共识</b>{r.consensus}</p>
          <p><b>下一步</b>{r.next}</p>
        </details>
      </article>;
    })}
    {records.length > 3 && <button className="memory-more" aria-expanded={all} onClick={()=>setAll(!all)}>
      {all ? "收起较早记忆" : "查看更多记忆（" + (records.length-3) + "）"}
    </button>}
  </>;
}
