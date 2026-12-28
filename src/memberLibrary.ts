// P6：身份卡展示数据源——与后台注入使用同一份 JSON 资料
// （references/personal-agents + references/academician-knowledge）。
import chenJson from "../references/personal-agents/chen-aero.json";
import linJson from "../references/personal-agents/lin.json";
import nieJson from "../references/academician-knowledge/nie.json";
import zhuangJson from "../references/academician-knowledge/zhuang.json";

export interface PersonalProfile {
  kind: "personal";
  id: string;
  name: string;
  discipline: string;
  identityNote?: string;
  education: string[];
  major: string;
  interests: string[];
  skills: { name: string; interest: boolean; note?: string }[];
  projects: {
    name: string;
    intro: string;
    type: string;
    content: string;
    myRole: string;
    transferable: string;
  }[];
}
export interface AcademicianProfile {
  kind: "academician";
  id: string;
  name: string;
  discipline: string;
  identityNote: string;
  summary: string;
  titles: string[];
  directions: string[];
  knowledge: { tag: string; text: string; confidence: string }[];
  cases: { name: string; coreProblem: string; strategy: string }[];
  sources: { title: string; displayTitle: string; url: string; displayable: boolean }[];
  publications: { title: string; authors: string; year: number | null; venue: string; url: string; readingScope: string }[];
}
export type ProfileView = PersonalProfile | AcademicianProfile;

interface PersonalJson {
  member: { id: string; name: string; discipline: string; identityNote?: string };
  levels: {
    l1_identity: { education: string[]; major: string; interests?: string[] };
    l2_skills: { skills: { name: string; basis: string; note?: string }[] };
    l3_projects: {
      projects: {
        name: string;
        intro: string;
        type: string;
        content: string;
        myRole: string;
        transferable: string;
      }[];
    };
  };
}
interface AcademicianJson {
  member: { id: string; name: string; discipline: string };
  profile: { summary: string; titles?: string[]; researchDirections?: string[] };
  knowledgePoints: { text: string; tag: string; attribution: string; confidence: string }[];
  cases: { name: string; coreProblem: string; strategy: string }[];
  sources: { title: string; displayTitle: string; url: string; displayable: boolean }[];
  publications: { title: string; authors: string; year: number | null; venue: string; url: string; readingScope: string }[];
}

function toPersonal(json: PersonalJson): PersonalProfile {
  return {
    kind: "personal",
    id: json.member.id,
    name: json.member.name,
    discipline: json.member.discipline,
    identityNote: json.member.identityNote,
    education: json.levels.l1_identity.education ?? [],
    major: json.levels.l1_identity.major,
    interests: json.levels.l1_identity.interests ?? [],
    skills: (json.levels.l2_skills.skills ?? []).map((s) => ({
      name: s.name,
      interest: s.basis === "interest",
      note: s.note,
    })),
    projects: json.levels.l3_projects.projects ?? [],
  };
}
function toAcademician(json: AcademicianJson, name: string, note: string): AcademicianProfile {
  return {
    kind: "academician",
    id: json.member.id,
    name,
    discipline: json.member.discipline,
    identityNote: note,
    summary: json.profile.summary.replace(/，中国工程院院士(?:（2013）)?/g,""),
    titles: (json.profile.titles ?? []).filter(t=>!t.includes("院士")),
    directions: json.profile.researchDirections ?? [],
    knowledge: (json.knowledgePoints ?? [])
      .filter((k) => k.attribution === "academician")
      .map((k) => ({ tag: k.tag, text: k.text, confidence: k.confidence })),
    cases: (json.cases ?? []).map((c) => ({
      name: c.name,
      coreProblem: c.coreProblem,
      strategy: c.strategy,
    })),
    sources: (json.sources ?? [])
      .filter((s) => s.displayable !== false)
      .map((s) => ({ title: s.title, displayTitle: s.displayTitle, url: s.url, displayable: s.displayable })),
    publications: (json.publications ?? []).map((p) => ({
      title: p.title,
      authors: p.authors,
      year: p.year ?? null,
      venue: p.venue,
      url: p.url,
      readingScope: p.readingScope,
    })),
  };
}

export const PROFILE_VIEWS: Record<string, ProfileView> = {
  chen: toPersonal(chenJson as unknown as PersonalJson),
  lin: toPersonal(linJson as unknown as PersonalJson),
  zhou: toAcademician(
    nieJson as unknown as AcademicianJson, "聂老师",
    "聂老师为基于公开学术资料（官网、报道、已发表期刊论文摘要/全文）构建的 AI 模拟角色，非本人。",
  ),
  li: toAcademician(
    zhuangJson as unknown as AcademicianJson, "庄老师",
    "庄老师为基于公开学术资料（官网、报道、已发表期刊文献全文）构建的 AI 模拟角色，非本人。",
  ),
};
/** 仅资料库中的学生可由真人接管，身份与当前座位无关。 */
export function isStudent(memberId: string) {
  return PROFILE_VIEWS[memberId]?.kind === "personal";
}
