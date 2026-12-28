import {createContext,useContext,useLayoutEffect,useRef} from "react";
import {createPortal} from "react-dom";
import type {Message} from "../contracts";
import type {Inspiration} from "../brainstorm/content";
import {IdeaPanel} from "../brainstorm/IdeaPanel";
import {teacherLabel} from "../teacherLabel";
import {sources} from "./sources";
export const OpenSource=createContext<(x:Inspiration)=>void>(()=>{});
export function SourceLinks({message:m}:{message?:Message}){
  const open=useContext(OpenSource);
  if(!m?.scriptCue || m.source!=="agent")return null;
  const list=sources[m.scriptCue];
  if(!list)return null;
  return <div className="source-tags">{list.map(x=>
    <button key={x.title} type="button" title={x.kind} onClick={e=>{
      e.stopPropagation();
      open({...x,author:teacherLabel(m.author.name),memberId:m.author.id,quote:m.text});
    }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d={x.kind==="项目与研究"?"M2 6V4h7l3 3h10v13H2V6Z":"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14"}/>
      </svg>{x.title}<span aria-hidden>↗</span>
    </button>)}</div>;
}
export function SourcePanel({item,close}:{item:Inspiration;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return createPortal(<dialog className="source-dialog" ref={ref} aria-label={item.title}
    onCancel={close} onKeyDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)close()}}>
    <IdeaPanel idea={item} panelRef={null} onClose={close}/>
  </dialog>,document.body);
}
