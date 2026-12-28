import {createProject,uid,type Project,type Message} from "../contracts";
import {presets} from "../themes";
import {type Cue,matches} from "./cues";


export function newMars():Project {
  const themeConfig=presets["mars-dome"];
  return {...createProject(themeConfig.name,"怎样为长期驻留火星的科研团队设计一个共享空间？"),
    themeConfig,themeChoice:"mars-dome",showStep:0,opened:true,
    summary:{positions:[],consensus:"尚未达成共识",next:"梳理生活和科研需求"}};
}
export function clearDiscussion(p:Project):Project{
  if(p.showStep!==undefined)return {...newMars(),id:p.id,activeTopicId:uid()};
  const id=uid();
  const reset={messages:[],drafts:{},draft:"",turns:[],ideas:[],relations:[],summarizedThrough:undefined,
    summary:{positions:[],consensus:"尚未达成共识",next:"围绕当前问题展开讨论"}};
  return {...p,...reset,opened:true,activeTopicId:id,
    topics:p.topics?.map(t=>t.id===(p.activeTopicId||"initial")?{...t,...reset,id}:t)};
}
export function appendSpeech(p:Project,m:Message,cues:Cue[]):Project{
  if(p.showStep!==undefined && m.source==="voice"){
    const text=correctMarsTerms(m.text);
    if(text!==m.text)m={...m,rawTranscript:m.text,text};
  }
  const k=p.showStep,c=k===undefined?undefined:cues[k];
  const ok=c && c.id===m.author.id && (matches(c,m.author.id,m.text)||(m.source==="agent"&&m.text===c.text));
  const posted={...m,turnId:m.id,scriptCue:ok?k!+1:undefined};
  return {...p,opened:true,messages:[...p.messages,posted],turns:p.turns?.filter(t=>t.id!==m.id),showStep:ok?k!+1:k};
}

// 只修复明确的术语组合，不用台词替换真人发言。
export function correctMarsTerms(text:string){
  return text.replace(/(?:琼顶|穷顶|穹鼎|穹定)(?=结构|覆盖|的|上|下|表面|玻璃|材料)/g,"穹顶")
    .replace(/(网格|一座|这个)(琼顶|穷顶|穹鼎|穹定)/g,"$1穹顶")
    .replace(/(可|分区|整体)?调[逛广](?=玻璃|材料|效果)/g,"$1调光")
    .replace(/电[制至]变色/g,"电致变色")
    .replace(/公共仓(?=室|内|外|的|空间|[，。！？]|$)/g,"公共舱")
    .replace(/火星住留/g,"火星驻留")
    .replace(/南极科考战/g,"南极科考站");
}
