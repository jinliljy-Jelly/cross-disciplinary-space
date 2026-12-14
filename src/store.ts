import { create } from "zustand";
import Dexie, { type Table } from "dexie";
import { createProject, type Project } from "./contracts";
class Database extends Dexie {
  projects!: Table<Project, string>;
  constructor() {
    super("spatial-collaboration");
    this.version(1).stores({ projects: "id" });
  }
}
const db = new Database();
let saving = Promise.resolve();
const deleted = new Set<string>();
interface State {
  projects: Project[];
  active: string;
  ready: boolean;
  error: string;
  init: () => Promise<void>;
  patch: (id: string, fn: (p: Project) => Project) => void;
  switchTo: (id: string) => void;
  add: (p: Project) => void;
  remove: (id: string) => Promise<void>;
}
export const useStore = create<State>((set, get) => ({
  projects: [],
  active: "",
  ready: false,
  error: "",
  init: async () => {
    try {
      let projects = await db.projects.toArray();
      if (!projects.length) {
        projects = [
          createProject(
            "一起制作一个机器人小狗",
            "小狗怎样回应摸头才自然？",
            true,
          ),
        ];
        await db.projects.bulkPut(projects);
      }
      const last = localStorage.getItem("activeProject");
      set({
        projects,
        active: projects.some((p) => p.id === last) ? last! : projects[0].id,
        ready: true,
      });
    } catch {
      set({
        projects: [
          createProject(
            "一起制作一个机器人小狗",
            "小狗怎样回应摸头才自然？",
            true,
          ),
        ],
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
      : createProject("未命名项目", "你们希望一起解决什么问题？");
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
}));
