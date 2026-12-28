import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseScript,matches} from "../src/teaching/cues";
import {minutes} from "../src/showMinutes";
import {roster,type Message} from "../src/contracts";
const rows=parseScript(readFileSync("src/teaching/mars.md","utf8"));
test("四幕的真人和智能体均对应公共屏成员，原稿可逐条匹配",()=>{
 assert.equal(rows.length,14);
 assert.deepEqual(rows.flatMap((r,i)=>r.human?[i+1]:[]),[1,2,4,7,9,14]);
 assert.doesNotMatch(rows[3].text,/南极|长城站|这么大|那么大/);
 assert.ok(matches(rows[3],"lin","我们只有六个人，社交空间要留多大？"));
 assert.ok(matches(rows[8],"lin","我觉得还要考虑心理上的需求"));
 assert.ok(!matches(rows[8],"chen","心理需求"));
 for(const act of new Set(rows.map(r=>r.act)))assert.ok(rows.some(r=>r.act===act && r.human));
 const history:Message[]=[];
 for(const [i,c] of rows.entries()){
   const author=roster.find(m=>m.id===c.id)!;
   assert.ok(author);
   if(c.human)assert.ok(matches(c,c.id,c.text),String(i+1));
   history.push({author,scriptCue:i+1,id:String(i),text:c.text,kind:"statement"});
   const m=minutes(history);
   assert.equal(m.positions.some(x=>x.includes("网格穹顶")),i>=7);
   assert.equal(m.positions.some(x=>x.includes("围护比选")),i>=9);
   assert.equal(m.positions.some(x=>x.includes("方案选择")),i===13);
   assert.equal(m.positions.some(x=>x.includes("长城站")),i>=4);
   assert.equal(m.positions.some(x=>x.includes("电致变色")),i>=10);
 }
 assert.ok(matches(rows[13],"chen","我们想采用调光玻璃"));
 assert.match(minutes(history).next,/数字模型/);
 assert.equal(minutes([]).positions.length,0);
});
test("第七句真人语音只说运输问题也能进入聂老师的自动回合",()=>{
 const p={...newMars(),showStep:6};
 const voice={id:"transport",author:p.slots.find(m=>m?.id==="chen")!,kind:"statement" as const,source:"voice" as const};
 const next=appendSpeech(p,{...voice,text:"这么大的结构怎么运输和建造？"},rows);
 assert.equal(next.messages.at(-1)?.scriptCue,7);
 assert.equal(next.showStep,7);
 assert.equal(rows[next.showStep!].id,"zhou");
 assert.ok(automaticCue(rows[next.showStep!]));
 assert.equal(appendSpeech(p,{...voice,text:"试试麦克风"},rows).showStep,6);
});
test("改述、错人、离题和手动动画提示",()=>{
 assert.ok(matches(rows[0],"lin","我们从空间功能入手吧"));
 assert.ok(matches(rows[1],"chen","6个人在上面待6个月"));
 assert.ok(!matches(rows[0],"chen",rows[0].text));
 assert.ok(!matches(rows[0],"lin","试试麦克风"));
 assert.ok(matches(rows[6],"chen","我们用网格穹顶吧"));
 assert.match(readFileSync("src/teaching/mars.md","utf8"),/第 8 句.*按 B[\s\S]*第 12 句.*按 G/);
});

import {speechDuration,turnGapMs} from "../src/teaching/speech";
test("五分钟内预留现场操作时间",()=>{
 const human=rows.filter(c=>c.human);
 assert.equal(rows.filter(c=>c.label.includes("个人 Agent")).length,4);
 const screen=rows.reduce((t,c,i)=>t+speechDuration([c.text])+(c.human?0:turnGapMs(rows[i-1].text)),0);
 const speech=human.reduce((t,c)=>t+c.text.length/3.5+5,0);
 const total=screen/1000+speech;
 console.log("气泡与间隔",screen/1000,"真人口述和识别",speech,"总计",total);
 assert.ok(total<=260);
});
import {newMars,clearDiscussion,appendSpeech} from "../src/teaching/mars";
test("离线火星按成员推进，清空后重新开始",()=>{
 let p=newMars();
 for(const [i,c] of rows.entries()){
   const author=p.slots.find(m=>m?.id===c.id)!;
   p=appendSpeech(p,{author,id:String(i),kind:"statement",source:c.human?"voice":"agent",text:c.text},rows);
   assert.equal(p.showStep,i+1);
 }
 const reset=clearDiscussion(p);
 assert.equal(reset.id,p.id);
 assert.notEqual(reset.activeTopicId,p.activeTopicId);
 assert.equal(reset.messages.length,0);
 assert.equal(reset.showStep,0);
});

import {correctMarsTerms} from "../src/teaching/mars";
import {frames,materials} from "../src/show/ideas";
test("火星资料只来自已发言的成员，9 张卡片对应新版 14 句",()=>{
 let p=newMars();
 assert.equal(materials(p,0).length,0);
 for(const [i,c] of rows.entries()){
   const author=p.slots.find(m=>m?.id===c.id)!;
   p=appendSpeech(p,{author,id:String(i),kind:"statement",source:c.human?"voice":"agent",text:c.text},rows);
   assert.equal(materials(p,i+1).length,[0,0,2,2,3,4,5,6,6,7,8,9,9,9][i]);
 }
 assert.deepEqual(frames.filter(f=>f.feature).map(f=>[f.at,f.id]),[[5,"card/station"],[6,"card/lounge"],[11,"card/window"]]);
 assert.equal(new Set(frames.map(f=>f.id)).size,9);
 const windowIdea=materials(p,11)[0];
 assert.equal(windowIdea.art,"window");
 assert.equal(windowIdea.memberId,"chen");
 assert.match(windowIdea.quote!,/电致变色舷窗/);
 assert.equal(materials(p,6)[0].author,"B同学 个人 Agent");
 assert.ok(materials(p,14).every(f=>f.quote && f.title));
});
test("火星语音纠正术语并保留原文，文字输入不改",()=>{
 const p=newMars(), author=p.slots.find(m=>m?.id==="chen")!;
 const text="一座琼顶覆盖公共仓。";
 const m={author,id:"m",kind:"statement" as const,text};
 const speech=appendSpeech({...p,showStep:6},{...m,source:"voice"},rows);
 assert.equal(speech.messages[0].rawTranscript,text);
 assert.equal(speech.messages[0].text,"一座穹顶覆盖公共舱。");
 assert.equal(appendSpeech(p,{...m,source:"manual"},rows).messages[0].text,text);
 assert.equal(correctMarsTerms("自由讨论公共仓库"),"自由讨论公共仓库");
 assert.equal(correctMarsTerms("在火星住留半年采用网格穷顶和调光玻璃。"),"在火星驻留半年采用网格穹顶和调光玻璃。");
});

import {automaticCue} from "../src/teaching/cues";
test("火星剧本只允许四句导师自动发言，代笔轮次必须等待人工操作",()=>{
 assert.deepEqual(rows.flatMap((c,i)=>automaticCue(c)?[i+1]:[]),[5,8,10,12]);
 assert.deepEqual(rows.flatMap((c,i)=>!c.human&&!automaticCue(c)?[i+1]:[]),[3,6,11,13]);
 assert.equal(automaticCue(undefined),false);
});

import {sources} from "../src/show/sources";
test("九张灵感卡片和七个引用轮次独立配置",()=>{
 assert.deepEqual(frames.map(f=>f.at),[3,3,5,6,7,8,10,11,12]);
 assert.equal(frames[2].title,"南极长城站中的公共空间");
 assert.deepEqual(Object.keys(sources).map(Number),[3,5,6,8,10,11,12]);
 assert.deepEqual(sources[11].map(s=>s.kind),["项目与研究","专业知识"]);
 for(const list of Object.values(sources)){
   assert.ok(list.length<=2 && list.every(s=>s.title && s.body && s.insight && s.art));
 }
});
