import {
  uid,
  type Project,
  type Message,
  type RoleDraft,
  type Turn,
} from "./contracts";
import { reply, type Mode } from "./ai";
import { isStudent } from "./memberLibrary";
import { filterAutoMention } from "./autoMention";
import { recentMemories } from "./memory";
import { useStore } from "./store";

export function opening(p: Project): Project {
  if (p.opened) return p;
  const roundId = uid();
  const turns = [1, 2].flatMap((i) => {
    const m = p.slots[i];
    return m
      ? [{ id: uid(), memberId: m.id, roundId, kind: "opening" as const }]
      : [];
  });
  return { ...p, opened: true, turns };
}

export function addressedTo(
  p: Project,
  from: string,
  text: string,
  selected?: string,
) {
  const peers = p.slots.filter((m) => m && m.id !== from);
  return (
    peers.find((m) => m?.id === selected)?.id ??
    peers.find((m) => m && text.includes("@" + m.name))?.id
  );
}

export function setDraft(
  p: Project,
  memberId: string,
  patch: Partial<RoleDraft>,
) {
  if (!isStudent(memberId)) return p;
  return {
    ...p,
    drafts: {
      ...p.drafts,
      [memberId]: { text: "", ...p.drafts?.[memberId], ...patch },
    },
  };
}

// 主动发言排在当前轮之后。收到确认时只冻结内容，轮到它时才写入记录、播放动作。
export function enqueue(p: Project, message: Message): Project {
  if (
    p.messages.some((m) => m.id === message.id) ||
    p.turns?.some((t) => t.id === message.id)
  )
    return p;
  const memberId = message.author.id;
  const drafts = { ...p.drafts };
  delete drafts[memberId];
  const turn: Turn = {
    id: message.id,
    roundId: message.id,
    memberId,
    kind: "post",
    post: message,
  };
  return { ...p, drafts, turns: [...(p.turns ?? []), turn] };
}

// 同一份状态同时保存原话与接下来的队列，刷新不重播、不把已回应者重新入队。
export function commitTurn(p: Project, turn: Turn, input: Message): Project {
  if (
    p.turns?.[0]?.id !== turn.id ||
    turn.memberId !== input.author.id ||
    !p.slots.some((m) => m?.id === turn.memberId) ||
    p.messages.some((m) => m.id === input.id || m.turnId === turn.id)
  )
    return p;
  const { memberId, roundId } = turn;
  const targetId = input.response || input.kind === "explanation" ? undefined : addressedTo(p, memberId, input.text, input.targetId);
  const message: Message = {
    ...input,
    targetId,
    turnId: turn.id,
    roundId,
    replyTo: turn.trigger,
  };
  const messages = [...p.messages, message];
  let turns = p.turns.slice(1);
  const next = (id: string, kind: Turn["kind"]): Turn => ({
    id: uid(),
    roundId,
    memberId: id,
    kind,
    trigger: message.id,
  });
  if (input.response === "explain") {
    turns.unshift(next(memberId, "explain"));
  } else if (targetId) {
    if (
      !messages.some((m) => m.roundId === roundId && m.author.id === targetId)
    ) {
      turns = turns.filter(
        (t) => t.roundId !== roundId || t.memberId !== targetId,
      );
      turns.unshift(next(targetId, "direct"));
    }
  } else if (turn.kind === "post" && !input.response) {
    const group = p.slots.flatMap((m) =>
      m && m.id !== memberId ? [next(m.id, "group")] : [],
    );
    turns.unshift(...group);
  }
  const drafts = { ...p.drafts };
  if (turn.kind !== "post" && turn.kind !== "explain") delete drafts[memberId];
  return { ...p, messages, drafts, turns };
}

export async function prepareReply(
  p: Project,
  memberId: string,
  mode: Mode,
  signal: AbortSignal,
  turn?: Turn,
) {
  const member = p.slots.find((m) => m?.id === memberId)!;
  const trigger = p.messages.find((m) => m.id === turn?.trigger);
  const draft = turn?.kind !== "explain" && isStudent(memberId) ? p.drafts?.[memberId] : undefined;
  const reference = p.messages.find(
    (m) => m.id === (draft?.reference ?? trigger?.reference),
  );
  const result = await reply(
    mode,
    {
      member,
      discipline: member.discipline,
      explain: turn?.kind === "explain",
      topic: p.topic,
      text:
        draft?.text ||
        trigger?.text ||
        (turn?.kind === "opening" ? "请就当前议题提出一个初步方案" : ""),
      messages: p.messages.slice(-300),
      participants: p.slots.flatMap((m) =>
        m ? [{ id: m.id, name: m.name }] : [],
      ),
      context: {
        trigger: trigger?.text,
        reference: reference?.text,
        targetId: draft?.targetId,
      },
      library:
        mode === "live" && isStudent(memberId)
          ? recentMemories(useStore.getState().library, memberId)
          : undefined,
    },
    signal,
    p.themeChoice === "mars-dome",
  );
  const text = filterAutoMention(result.text ?? "");
  if (!text || Array.from(text).length > 120)
    throw Error("回答为空或超过 120 字，请重试。");
  return {
    ...result,
    text,
    targetId: addressedTo(
      p,
      memberId,
      text,
      draft?.targetId ?? result.targetId,
    ),
  };
}
