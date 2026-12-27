import { create } from "zustand";
import Dexie, { type Table } from "dexie";
import { DEMO_ONLY } from "../config";
import {
  createProject,
  libraryKey,
  type LibraryRecord,
  type Project,
} from "./contracts";
class Database extends Dexie {
  projects!: Table<Project, string>;
  library!: Table<LibraryRecord, string>;
  constructor() {
    super("spatial-collaboration");
    this.version(1).stores({ projects: "id" });
    // P6：协作记忆表（增量新表，旧 projects 数据不动）
    this.version(2).stores({
      projects: "id",
      library: "id, *memberIds, projectId, topicId",
    });
  }
}
const db = new Database();
const demoTopic = "小狗怎样回应摸头才自然？";
const demoName = "一起制作一个机器人小狗";
export function editableProjectName(p: Project) {
  return p.name === demoName || p.name === "未命名项目" ? "" : p.name;
}
export function unusedDemo(p: Project) {
  return p.topic === demoTopic && p.name === demoName &&
    !p.topics && !p.messages.length && !p.draft && !p.ideas?.length && !p.relations?.length;
}
function initialProject() {
  return DEMO_ONLY
    ? createProject(demoName, demoTopic, true)
    : createProject("", "");
}
let saving = Promise.resolve();
export function pendingSaves() {
  return saving;
}
const deleted = new Set<string>();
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
      let projects = await db.projects.toArray();
      if (!projects.length) {
        projects = [initialProject()];
        await db.projects.bulkPut(projects);
      }
      const library = await db.library.toArray();
      const last = localStorage.getItem("activeProject");
      set({
        projects,
        library,
        active: projects.some((p) => p.id === last) ? last! : projects[0].id,
        ready: true,
      });
    } catch {
      set({
        projects: [initialProject()],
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
    if (p)
      saving = saving
        .then(() => db.projects.put(p))
        .then(() => {})
        .catch(() => set({ error: "保存失败，请检查浏览器存储空间" }));
  },
  switchTo: (id) => {
    localStorage.setItem("activeProject", id);
    set({ active: id });
  },
  remove: async (id) => {
    if (!get().projects.some((p) => p.id === id)) return;
    let projects = get().projects.filter((p) => p.id !== id);
    const replacement = projects.length
      ? null
      : initialProject();
    if (replacement) projects = [replacement];
    const active = get().active === id ? projects[0].id : get().active;
    deleted.add(id);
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
    localStorage.setItem("activeProject", active);
  },
  add: (p) => {
    set({ projects: [...get().projects, p], active: p.id });
    localStorage.setItem("activeProject", p.id);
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
