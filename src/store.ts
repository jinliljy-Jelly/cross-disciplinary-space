import { LIVE, DEMO_ONLY } from "./config";
import { newMars } from "./teaching/mars";
import { create } from "zustand";
import { isStudent } from "./memberLibrary";
import Dexie, { type Table } from "dexie";
import {
  createProject,
  publicProject,
  libraryKey,
  type LibraryRecord,
  type Project,
} from "./contracts";
import { presets } from "./themes";

function marsProject(): Project {
  if(!LIVE) return newMars();
  const themeConfig = presets["mars-dome"];
  const project = createProject(themeConfig.name, "火星科研穹顶如何兼顾结构安全和自然采光？", false);
  return {
    ...project,
    themeChoice: "mars-dome",
    themeConfig,
    summary: { ...project.summary, next: "比较穹顶网格密度对结构和采光的影响" },
  };
}

function defaultProjects() {
  return [
    createProject("制作机器狗", "小狗怎样回应摸头才自然？", true),
    marsProject(),
  ];
}

class Database extends Dexie {
  projects!: Table<Project, string>;
  library!: Table<LibraryRecord, string>;
  constructor() {
    super(LIVE ? "spatial-collaboration-public-v07" : "cds-offline-mars-v1");
    this.version(1).stores({ projects: "id" });
    // P6：协作记忆表（增量新表，旧 projects 数据不动）
    this.version(2).stores({
      projects: "id",
      library: "id, *memberIds, projectId, topicId",
    });
    // 仅升级旧库时补齐示例，用户之后改名或删除都不会重新添加。
    this.version(3).stores({}).upgrade(async (tx) => {
      const projects = tx.table<Project, string>("projects");
      const existing = await projects.toArray();
      if (existing.length && !existing.some((p) => p.name === presets["mars-dome"].name))
        await projects.add(marsProject());
    });
  }
}
const db = new Database();
let saving = Promise.resolve();
const deleted = new Set<string>();
// 刷新可能打断最后一次 IndexedDB 事务。仅为仍在排队的写入保留同一标签页的快照。
type Snapshot = Project & { savedAtMs?: number };
const pending = new Map<string, Snapshot>();
const recoveryKey = LIVE ? "spatial:pending-projects" : "offline:pending-projects";
const activeKey = LIVE ? "publicActiveProject" : "offlineActiveProject";
if (typeof window !== "undefined")
  window.addEventListener("pagehide", () => {
    try {
      const entries = [...pending.values()].filter((p) => !deleted.has(p.id));
      if (entries.length)
        sessionStorage.setItem(recoveryKey, JSON.stringify(entries));
      else sessionStorage.removeItem(recoveryKey);
    } catch {
      /* 浏览器禁用会话存储时仍走 IndexedDB */
    }
  });

function persist(project: Project, onError: () => void) {
  const snapshot = { ...project, savedAtMs: Date.now() };
  pending.set(project.id, snapshot);
  saving = saving
    .then(async () => {
      if (deleted.has(snapshot.id) || pending.get(snapshot.id) !== snapshot)
        return;
      await db.projects.put(snapshot);
      if (pending.get(snapshot.id) === snapshot) pending.delete(snapshot.id);
    })
    .catch(onError);
}
async function restorePending(projects: Snapshot[]) {
  let cached: Snapshot[];
  try {
    cached = JSON.parse(sessionStorage.getItem(recoveryKey) ?? "[]");
  } catch {
    return;
  }
  if (!Array.isArray(cached) || !cached.length) return;
  const recovered = projects
    .filter((p) =>
      cached.some(
        (q) => q?.id === p.id && (q.savedAtMs ?? 0) > (p.savedAtMs ?? 0),
      ),
    )
    .map((p) => cached.find((q) => q?.id === p.id)!);
  if (recovered.length) {
    await db.projects.bulkPut(recovered);
    for (const p of recovered)
      projects[projects.findIndex((q) => q.id === p.id)] = p;
  }
  try {
    sessionStorage.removeItem(recoveryKey);
  } catch {
    /* 可选缓存 */
  }
}
// 旧版允许代专家手写和录音。保留未发表的文字供学生认领，避免刷新后代专家发出。
function recoverDrafts<T extends Pick<Project, "draft" | "drafts" | "turns">>(topic: T): T {
  // 迁移主分支学生面板的分话题草稿，已存在的公共屏草稿优先。
  const { studentDrafts, ...rest } = topic as T & {
    studentDrafts?: Record<string, { text: string; target: string; reference?: string }>;
  };
  if (studentDrafts) {
    const drafts = { ...topic.drafts };
    for (const [id, old] of Object.entries(studentDrafts)) {
      if (!isStudent(id) || drafts[id]) continue;
      const mode = old.target === "solo" || old.target === "explain" ? old.target : undefined;
      drafts[id] = { text: old.text, reference: old.reference, response: mode,
        targetId: mode ? undefined : old.target || undefined };
    }
    topic = { ...rest, drafts } as T;
  }
  const pending = [topic.draft];
  const turns = topic.turns?.filter(({ memberId, post }) => {
    if (!post || post.source === "agent" || isStudent(memberId)) return true;
    pending.push(post.text);
    return false;
  });
  const drafts = { ...topic.drafts };
  for (const [id, draft] of Object.entries(drafts)) {
    if (isStudent(id)) continue;
    pending.push(draft.text);
    delete drafts[id];
  }
  return pending.length === 1
    ? topic
    : { ...topic, turns, drafts, draft: pending.filter(Boolean).join("\n") };
}

interface State {
  projects: Project[];
  active: string;
  ready: boolean;
  error: string;
  /** 协作记忆（P6）：全部记录，按成员隔离由查询方用 memberIds 过滤 */
  library: LibraryRecord[];
  init: () => Promise<void>;
  patch: (id: string, fn: (p: Project) => Project) => void;
  switchTo: (id: string) => void;
  add: (p: Project) => void;
  remove: (id: string) => Promise<void>;
  /** 保存协作记忆；同一项目+问题+成员组合重复保存时返回 false 且不写入 */
  saveToLibrary: (record: LibraryRecord) => Promise<boolean>;
}
export const useStore = create<State>((set, get) => ({
  projects: [],
  active: "",
  ready: false,
  error: "",
  library: [],
  init: async () => {
    try {
      const stored = await db.projects.toArray();
      await restorePending(stored);
      let projects: Project[] = stored.map((p) => ({
        ...recoverDrafts(publicProject(p)),
        topics: p.topics?.map(recoverDrafts),
      }));
      if (!projects.length) {
        projects = defaultProjects();
        await db.projects.bulkPut(projects);
      }
      const library = await db.library.toArray();
      const last = localStorage.getItem(activeKey);
      set({
        projects,
        library,
        active: projects.find((p) => p.id === last)?.id ??
          projects.find((p) => DEMO_ONLY ? p.name === "制作机器狗" : LIVE ? p.themeChoice==="mars-dome" : p.showStep!==undefined)?.id ?? projects[0].id,
        ready: true,
      });
    } catch {
      set({
        projects: defaultProjects(),
        ready: true,
        error: "本地保存不可用，请保持页面开启",
      });
      set({ active: get().projects[0].id });
    }
  },
  patch: (id, fn) => {
    if (deleted.has(id)) return;
    const projects = get().projects.map((p) => (p.id === id ? fn(p) : p));
    set({ projects });
    const p = projects.find((p) => p.id === id);
    if (p) persist(p, () => set({ error: "保存失败，请检查浏览器存储空间" }));
  },
  switchTo: (id) => {
    localStorage.setItem(activeKey, id);
    set({ active: id });
  },
  remove: async (id) => {
    if (!get().projects.some((p) => p.id === id)) return;
    let projects = get().projects.filter((p) => p.id !== id);
    const replacement = projects.length
      ? null
      : createProject("未命名项目", "你们希望一起解决什么问题？");
    if (replacement) projects = [replacement];
    const active = get().active === id ? projects[0].id : get().active;
    deleted.add(id);
    pending.delete(id);
    saving = saving
      .then(async () => {
        await db.transaction("rw", db.projects, async () => {
          await db.projects.delete(id);
          if (replacement) await db.projects.put(replacement);
        });
      })
      .catch(() => {
        deleted.delete(id);
        set({ error: "删除项目失败，请检查浏览器存储" });
        throw Error("删除项目失败");
      });
    try {
      await saving;
    } catch {
      saving = Promise.resolve();
      return;
    }
    set({ projects, active });
    localStorage.setItem(activeKey, active);
  },
  add: (p) => {
    set({ projects: [...get().projects, p], active: p.id });
    localStorage.setItem(activeKey, p.id);
    saving = saving
      .then(() => db.projects.put(p))
      .then(() => {})
      .catch(() => set({ error: "项目保存失败" }));
  },
  saveToLibrary: async (record) => {
    const exists = get().library.some(
      (x) =>
        libraryKey(x.projectId, x.topicId, x.memberIds) ===
        libraryKey(record.projectId, record.topicId, record.memberIds),
    );
    if (exists) return false;
    saving = saving
      .then(() => db.library.put(record))
      .then(() => {})
      .catch(() => set({ error: "协作记忆保存失败" }));
    try {
      await saving;
    } catch {
      saving = Promise.resolve();
      return false;
    }
    set({ library: [...get().library, record] });
    return true;
  },
}));
