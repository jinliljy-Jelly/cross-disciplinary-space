import {test} from "node:test";
import assert from "node:assert/strict";
import {StudentSessions} from "../server/devices/studentSessions";
import {DeviceRegistry} from "../server/devices/registry";

test("机器人代笔须成功上屏并按确认，只发送一次；错轮取消后可以重新申请",async()=>{
  const registry=new DeviceRegistry();
  registry.register({id:"stu-b",memberId:"lin",baseUrl:"http://mock"});
  const writes:string[]=[];
  const sessions=new StudentSessions(registry,async(url,init)=>{
    writes.push(String(url)+String(init?.body));
    return new Response("{}");
  },text=>[text]);
  const events:{event:string;requestId:string;text?:string}[]=[];
  const socket={send:(s:string)=>events.push(JSON.parse(s))};
  const send=(kind:string,requestId:string,text?:string)=>sessions.receive(socket,JSON.stringify({
    kind,requestId,memberId:"lin",text
  }));
  sessions.receive(socket,JSON.stringify({kind:"bind",sessionId:"test",projectId:"mars",topicId:"initial",members:["lin"]}));
  sessions.deviceEvent("stu-b","agent.request");
  send("cancel",events[0].requestId);
  sessions.deviceEvent("stu-b","agent.request");
  const req=events.at(-1)!;
  assert.equal(req.event,"generate");
  assert.notEqual(req.requestId,events[0].requestId);
  send("ready",req.requestId,"我们先从功能开始讨论。");
  assert.equal(sessions.confirmDevice("stu-b"),undefined);
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.ok(writes.some(x=>x.includes("/draft")));
  assert.ok(!events.some(e=>e.event==="sent"));
  sessions.confirmDevice("stu-b");
  sessions.confirmDevice("stu-b");
  assert.deepEqual(events.filter(e=>e.event==="sent").map(e=>e.text),["我们先从功能开始讨论。"]);
});
