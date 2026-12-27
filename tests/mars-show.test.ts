import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseScript,matches,sceneAt} from "../src/teaching/cues";
import {minutes} from "../src/showMinutes";
import {roster,type Message} from "../src/contracts";
const rows=parseScript(readFileSync("src/teaching/mars.md","utf8"));
test("四幕的真人和智能体均对应公共屏成员，原稿可逐条匹配",()=>{
 assert.equal(rows.length,16);
 assert.deepEqual(rows.flatMap((r,i)=>r.human?[i+1]:[]),[1,2,4,7,11,16]);
 assert.ok(matches(rows[10],"lin","我觉得还要考虑心理上的需求"));
 assert.ok(!matches(rows[10],"chen","心理需求"));
 for(const act of new Set(rows.map(r=>r.act)))assert.ok(rows.some(r=>r.act===act && r.human));
 const history:Message[]=[];
 for(const [i,c] of rows.entries()){
   const author=roster.find(m=>m.id===c.id)!;
   assert.ok(author);
   if(c.human)assert.ok(matches(c,c.id,c.text),String(i+1));
   history.push({author,scriptCue:i+1,id:String(i),text:c.text,kind:"statement"});
   const m=minutes(history);
   assert.equal(m.positions.some(x=>x.includes("长城站")),i>=4);
   assert.equal(m.positions.some(x=>x.includes("电致变色")),i>=13);
 }
 assert.match(minutes(history).next,/数字模型/);
 assert.equal(minutes([]).positions.length,0);
});
test("改述、错人、离题和两个动画边界",()=>{
 assert.ok(matches(rows[0],"lin","我们从空间功能入手吧"));
 assert.ok(matches(rows[1],"chen","6个人在上面待6个月"));
 assert.ok(!matches(rows[0],"chen",rows[0].text));
 assert.ok(!matches(rows[0],"lin","试试麦克风"));
 assert.ok(matches(rows[6],"chen","不妨试试模结构"));
 assert.deepEqual([0,9,10,13,14,16,0].map(sceneAt),[0,0,1,1,2,2,0]);
});

import {speechDuration,turnGapMs} from "../src/teaching/speech";
test("五分钟内预留现场操作时间",()=>{
 const human=rows.filter(c=>c.human);
 assert.equal(rows.filter(c=>c.label.includes("个人 Agent")).length,5);
 const screen=rows.reduce((t,c,i)=>t+speechDuration([c.text])+(c.human?0:turnGapMs(rows[i-1].text)),0);
 const speech=human.reduce((t,c)=>t+c.text.length/3.5+5,0);
 const total=screen/1000+speech;
 console.log("气泡与间隔",screen/1000,"真人口述和识别",speech,"总计",total);
 assert.ok(total<=260);
});
