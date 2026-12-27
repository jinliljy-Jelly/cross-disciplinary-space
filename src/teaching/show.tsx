import {useState} from "react";
import {type Project} from "../contracts";
import {type Discussion} from "../show/useDiscussion";
import {cues} from "../showData";
export function Controls({d,p,manual,setManual}:{d:Discussion;p:Project;manual:boolean;setManual:(v:boolean)=>void}){
  const [panel,open]=useState(false);
  const {n,cue,busy,held:pause,hold,fast,speed,playing,reset,recording:voice,readLine:scripted}=d;
  const warning=p.offCue?"已记录，未推进。请补说或放行。":"";
  function go(k:number){d.locate(k);open(false)}
  const bar=<div className="cuebar">
    <button onClick={()=>open(!panel)} className="purple">脚本演示 · {n}/{cues.length}</button>
    <span className="cueinfo">{warning || (voice?"正在接收发言":cue?(cue.human?"等待 "+cue.label:pause?"已暂停":"即将发言 · "+cue.label.split("（")[0]):"本轮结束")}</span>
    {warning&&<button onClick={()=>go(n+1)} disabled={busy||voice}>放行</button>}
    {playing&&<button onClick={d.dismiss}>收起本句</button>}
    <button onClick={()=>hold(!pause)}>{pause?"继续接话":"暂停接话"}</button>
    <button onClick={()=>open(!panel)}> {panel?"收起":"场控"} </button>
    {panel&&<section className="cuepanel">
      <strong>{cue?.act??"演示结束"}</strong>
      <p>{cue?.label}　{cue?.text}</p>
      <div><button className="purple" disabled={busy||voice||!cue} onClick={scripted}>代读本句</button>
      <button disabled={busy||voice||!cue} onClick={()=>go(n+1)}>跳过本句</button>
      <button onClick={()=>{reset();open(false);setManual(false)}} disabled={voice}>重新开始</button></div>
      <p>定位到指定发言，保留已有记录</p>
      <select aria-label="定位发言" disabled={busy||voice} value={n} onChange={e=>go(+e.target.value)}>
        {cues.map((c,i)=><option key={i} value={i}>{i+1} · {c.label.split("（")[0]} · {c.text.slice(0,18)}</option>)}
        <option value={cues.length}>结束</option>
      </select>
      <p><label><input type="checkbox" checked={fast} onChange={e=>speed(e.target.checked)}/> 缩短接话间隔</label>
      <label><input type="checkbox" checked={manual} onChange={e=>setManual(e.target.checked)}/> 手动动画 B / G</label></p>
      <small>机器人或人物面板发言。代读标为脚本。暂停只影响自动接话。</small>
    </section>}
  </div>;
  return bar;
}
