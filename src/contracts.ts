import type { SceneSpec } from "./scene/spec";
import type { ThemeChoice, ThemeConfig } from "./themes";
export type AvatarState =
  "entering" | "idle" | "listening" | "thinking" | "speaking" | "leaving";
export interface Member {
  id: string;
  name: string;
  discipline: string;
  model: string;
  profile: string;
  kind: "user" | "ai";
}
export interface Message {
  id: string;
  author: Member;
  text: string;
  kind: "statement" | "explanation";
  reference?: string;
  autoMention?: boolean;
}
export interface Summary {
  positions: string[];
  consensus: string;
  next: string;
}
export interface DiscussionTopic {
  id: string;
  title: string;
  messages: Message[];
  summary: Summary;
  draft: string;
  ideas?: Idea[];
  relations?: IdeaRelation[];
}
export interface Project {
  sceneSpec?: SceneSpec;
  coreModelUrl?: string;
  sceneDescription?: string;
  themeChoice?: ThemeChoice;
  themeConfig?: ThemeConfig;
  id: string;
  name: string;
  topic: string;
  topics?: DiscussionTopic[];
  activeTopicId?: string;
  slots: (Member | null)[];
  messages: Message[];
  ideas?: Idea[];
  relations?: IdeaRelation[];
  summary: Summary;
  opened: boolean;
  draft: string;
}
export interface DeviceEvent {
  eventId: string;
  event: string;
  deviceId: string;
  userId: string;
  projectId: string;
  sessionId: string;
  timestamp: number;
  payload?: Record<string, unknown>;
}
export interface SceneConfig {
  theme: string;
  environment: string;
  centralObject: string;
  props: string[];
  layout: string;
  participantCount: number;
}
export interface Idea {
  id: string;
  title: string;
  sourceMessageIds: string[];
  status: "proposed" | "accepted" | "disputed";
}
export interface IdeaRelation {
  source: string;
  target: string;
  type: "support" | "challenge" | "supplement";
}
export interface SceneChange {
  id: string;
  ideaId: string;
  objectId: string;
  operation: "show" | "hide" | "recolor";
}
export const roster: Member[] = [
  {
    id: "zhou",
    name: "周院士",
    discipline: "机器人研究",
    model: "character",
    profile: "character-profile",
    kind: "ai",
  },
  {
    id: "chen",
    name: "陈同学",
    discipline: "精密仪器",
    model: "stu-character-a",
    profile: "stu-character-a-profile",
    kind: "ai",
  },
  {
    id: "lin",
    name: "林同学",
    discipline: "工业设计",
    model: "stu-character-b",
    profile: "stu-character-b-profile",
    kind: "ai",
  },
  {
    id: "me",
    name: "我",
    discipline: "建筑学",
    model: "stu-character-c",
    profile: "stu-character-c-profile",
    kind: "user",
  },
  {
    id: "li",
    name: "李院士",
    discipline: "人机交互",
    model: "character-b",
    profile: "character-b-profile",
    kind: "ai",
  },
];
// randomUUID requires a secure context; getRandomValues also works over HTTP.
export function uid(): string {
  const cryptoAPI = globalThis.crypto;
  if (typeof cryptoAPI?.randomUUID === "function") return cryptoAPI.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof cryptoAPI?.getRandomValues === "function") {
    cryptoAPI.getRandomValues(bytes);
  } else {
    // Legacy fallback for record IDs only, never authentication tokens.
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
export function createProject(
  name: string,
  topic: string,
  showcase = false,
): Project {
  return {
    id: uid(),
    name,
    topic,
    slots: [
      showcase ? { ...roster[0] } : null,
      { ...roster[1] },
      { ...roster[2] },
      null,
    ],
    messages: [],
    summary: {
      positions: [],
      consensus: "尚未达成共识",
      next: "讨论小狗如何自然地回应摸头",
    },
    opened: false,
    draft: "",
  };
}
export function replaceMember(
  p: Project,
  index: number,
  member: Member | null,
): Project {
  if (!member && p.slots.filter(Boolean).length <= 2)
    throw Error("至少保留两人，请选择替代成员");
  if (member && p.slots.some((m, i) => i !== index && m?.id === member.id))
    throw Error("该成员已在场");
  return { ...p, slots: p.slots.map((m, i) => (i === index ? member : m)) };
}
export function responders(p: Project, target?: string) {
  if (target) {
    const m = p.slots.find((m) => m?.id === target);
    return m ? [m] : [];
  }
  return p.slots.filter((m): m is Member => !!m && m.kind === "ai");
}

export function projectTopics(p: Project): DiscussionTopic[] {
  const current: DiscussionTopic = {
    id: p.activeTopicId || "initial",
    title: p.topic,
    messages: p.messages,
    summary: p.summary,
    draft: p.draft,
    ideas: p.ideas,
    relations: p.relations,
  };
  return (p.topics || [current]).map((t) =>
    t.id === current.id ? current : t,
  );
}
export function selectTopic(p: Project, id: string): Project {
  const topics = projectTopics(p);
  const t = topics.find((t) => t.id === id);
  if (!t) return p;
  return {
    ...p,
    topics,
    activeTopicId: t.id,
    topic: t.title,
    messages: t.messages,
    summary: t.summary,
    draft: t.draft,
    ideas: t.ideas,
    relations: t.relations,
  };
}
export function appendTopic(p: Project, title: string): Project {
  const name = title.trim();
  if (!name) return p;
  const topics = projectTopics(p);
  const existing = topics.find((t) => t.title === name);
  if (existing) return selectTopic(p, existing.id);
  const t: DiscussionTopic = {
    id: uid(),
    title: name,
    messages: [],
    draft: "",
    summary: {
      positions: [],
      consensus: "尚未达成共识",
      next: "围绕当前问题提出初步观点",
    },
  };
  return selectTopic({ ...p, topics: [...topics, t] }, t.id);
}
