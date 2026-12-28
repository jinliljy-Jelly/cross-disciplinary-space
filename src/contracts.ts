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
export interface Citation {
  id: string;
  sourceId: string;
  displayTitle: string;
  url?: string;
  confidence: string;
}
export interface Message {
  rawTranscript?:string;
  scriptCue?:number;
  teachingMode?:string;
  stage?:string;
  autoReply?:boolean;
  id: string;
  author: Member;
  text: string;
  kind: "statement" | "explanation";
  reference?: string;
  response?: "solo" | "explain";
  autoMention?: boolean;
  source?: "manual" | "voice" | "agent";
  channel?: "web" | "device";
  targetId?: string;
  replyTo?: string;
  turnId?: string;
  roundId?: string;
  citations?: Citation[];
}
export interface MemoryPreview {
  topic: string;
  consensus: string;
  members: Record<string, { task: string; tags: string[] }>;
}
export interface Summary {
  disagreements?: string[];
  memory?: MemoryPreview;
  positions: string[];
  consensus: string;
  next: string;
}
/** 协作记忆记录（P6）：一次讨论的成果，存入参与讨论的个人 Agent 的 L4 */
export interface LibraryRecord {
  memory?: MemoryPreview;
  id: string;
  /** 参与讨论的个人 Agent 的 member.id（一份存储、按人隔离） */
  memberIds: string[];
  projectId: string;
  projectName: string;
  topicId: string;
  topic: string;
  savedAt: string;
  participants: string[];
  positions: string[];
  consensus: string;
  next: string;
}
/** 协作记忆去重键：同一项目 + 同一讨论问题只保存一次 */
export function libraryKey(
  projectId: string,
  topicId: string,
  memberIds: string[],
): string {
  return [projectId, topicId, [...memberIds].sort().join("+")].join("|");
}
export interface RoleDraft {
  response?: "solo" | "explain";
  text: string;
  targetId?: string;
  reference?: string;
}
export interface Turn {
  id: string;
  roundId: string;
  memberId: string;
  kind: "opening" | "group" | "direct" | "post" | "explain";
  trigger?: string;
  post?: Message;
}
interface DiscussionState {
  drafts?: Record<string, RoleDraft>;
  turns?: Turn[];
  summarizedThrough?: string;
}
export interface DiscussionTopic extends DiscussionState {
  id: string;
  title: string;
  messages: Message[];
  summary: Summary;
  draft: string;
  ideas?: Idea[];
  relations?: IdeaRelation[];
}
export interface Project extends DiscussionState {
  showStep?:number;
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
    name: "聂老师",
    discipline: "结构工程",
    model: "character",
    profile: "character-profile",
    kind: "ai",
  },
  {
    id: "chen",
    name: "A 同学",
    discipline: "航空航天工程",
    model: "stu-character-b",
    profile: "stu-character-b-profile",
    kind: "ai",
  },
  {
    id: "lin",
    name: "Pluto",
    discipline: "建筑学",
    model: "stu-character-a",
    profile: "stu-character-a-profile",
    kind: "ai",
  },
  {
    id: "li",
    name: "庄老师",
    discipline: "建筑设计",
    model: "character-b",
    profile: "character-b-profile",
    kind: "ai",
  },
];
// randomUUID requires a secure context; getRandomValues also works over HTTP.
export function uid(): string {
  const cryptoAPI = globalThis.crypto;
  if (typeof cryptoAPI?.randomUUID === "function")
    return cryptoAPI.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof cryptoAPI?.getRandomValues === "function") {
    cryptoAPI.getRandomValues(bytes);
  } else {
    // Legacy fallback for record IDs only, never authentication tokens.
    for (let i = 0; i < bytes.length; i++)
      bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
export function createProject(
  name: string,
  topic: string,
  showcase = false,
): Project {
  // 席位：新建项目默认两院士+两学生全部入座（最终演示形态）；
  // 展示项目预留一个空位。
  return {
    id: uid(),
    name,
    topic,
    slots: showcase
      ? [{ ...roster[0] }, { ...roster[1] }, { ...roster[2] }, null]
      : [
          { ...roster[0] }, // zhou → 聂院士
          { ...roster[1] }, // chen → 学生 A
          { ...roster[2] }, // lin → 学生 B
          { ...roster[3] }, // li → 庄院士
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
  if (member && !roster.some((m) => m.id === member.id && m.kind === member.kind))
    throw Error("请选择现有成员");
  if (!member && p.slots.filter(Boolean).length <= 2)
    throw Error("至少保留两人，请选择替代成员");
  if (member && p.slots.some((m, i) => i !== index && m?.id === member.id))
    throw Error("该成员已在场");
  const old = p.slots[index];
  if (old?.id === member?.id) return p;
  const slots = p.slots.map((m, i) => (i === index ? member : m));
  if (!old) return { ...p, slots };
  const topics = projectTopics(p).map((t) => {
    const drafts = { ...t.drafts };
    delete drafts[old.id];
    for (const [id, draft] of Object.entries(drafts))
      if (draft.targetId === old.id)
        drafts[id] = { ...draft, targetId: undefined };
    return {
      ...t,
      drafts,
      turns: t.turns?.filter((turn) => turn.memberId !== old.id),
    };
  });
  return {
    ...p,
    slots,
    topics,
    ...discussionFields(
      topics.find((t) => t.id === (p.activeTopicId || "initial"))!,
    ),
  };
}
function discussionFields(t: DiscussionTopic) {
  return { drafts: t.drafts, turns: t.turns };
}

// 不改历史消息作者快照，旧的全局草稿由操作者手动分配。
export function publicProject(p: Project): Project {
  const slots = p.slots.map((m) => {
    if (!m || m.kind === "user" || m.id === "me") return null;
    const profile = roster.find((r) => r.id === m.id);
    return profile
      ? { ...m, name: profile.kind==="ai"?profile.name:m.name, discipline: m.id==="chen"?profile.discipline:m.discipline, model: profile.model, profile: profile.profile }
      : m;
  });
  const vacant = p.slots.findIndex((m) => m?.kind === "user" || m?.id === "me");
  while (slots.filter(Boolean).length < 2) {
    const i = vacant >= 0 && !slots[vacant] ? vacant : slots.indexOf(null);
    if (i < 0) break;
    slots[i] = { ...roster.find((r) => !slots.some((m) => m?.id === r.id))! };
  }
  return { ...p, slots, opened: p.opened || p.messages.length > 0 };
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
    drafts: p.drafts,
    turns: p.turns,
    summarizedThrough: p.summarizedThrough,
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
    drafts: t.drafts,
    turns: t.turns,
    summarizedThrough: t.summarizedThrough,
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
