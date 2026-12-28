import {uid,type Project,type Message,type Member} from "../contracts";
import {planTurn,recentForDispatch,needsHuman} from "./discussion";
import {dispatchTurn,reply} from "./ai";
import {recentMemories} from "../memory";
import {useStore} from "../store";
import {isStudent} from "../memberLibrary";

const history=(p:Project)=>p.messages.map(m=>({...m,mode:m.teachingMode,
  source:m.autoReply?"ai" as const:m.source==="agent"?"agent" as const:"human" as const}));
export function answer(p:Project,member:Member,text:string,signal:AbortSignal,support=false){
  return reply("live",{member,text,topic:p.topic,messages:history(p),support,
    discipline:member.discipline,explain:false,
    library:isStudent(member.id)?recentMemories(useStore.getState().library,member.id):undefined},signal);
}
export async function* respond(p:Project,m:Message,signal:AbortSignal){
  if(m.response==="solo")return;
  const messages=history(p);
  const candidates=p.slots.filter((x):x is Member=>!!x);
  const dispatch=(data:unknown)=>dispatchTurn(data,AbortSignal.any([signal,AbortSignal.timeout(5500)]));
  const input={topic:p.topic,candidates,lastSpeaker:m.author.id};
  let plan=await planTurn({...input,text:m.text,recent:recentForDispatch(messages)},dispatch);
  let ids=m.response==="explain"?[m.author.id]:m.targetId?[m.targetId]:plan.speakers;
  for(let i=0;i<2&&ids[i];i++){
    signal.throwIfAborted();
    const member=candidates.find(x=>x.id===ids[i]);
    if(!member)return;
    const move=plan.moves?.[member.id];
    const explain=m.response==="explain";
    const result=await reply("live",{member,topic:p.topic,text:m.text,messages,move,stage:plan.stage,
      explain,discipline:m.author.discipline,
      library:isStudent(member.id)?recentMemories(useStore.getState().library,member.id):undefined},signal);
    const next:Message={id:uid(),author:member,text:result.text,kind:explain?"explanation":"statement",
      source:"agent",autoReply:true,replyTo:m.id,teachingMode:move?.mode,stage:plan.stage,citations:result.citations};
    yield next;
    if(i||explain||m.targetId||plan.waitForHuman||needsHuman(result,move?.mode)||
        (!result.continueDiscussion&&plan.mentioned.length<2))return;
    if(!ids[1]&&result.continueDiscussion&&!plan.converged&&!plan.mentioned.length){
      messages.push({...next,source:"ai",mode:move?.mode});
      plan=await planTurn({...input,text:next.text,recent:recentForDispatch(messages),spoken:[member.id]},dispatch);
      ids=[ids[0],...plan.speakers];
    }
  }
}