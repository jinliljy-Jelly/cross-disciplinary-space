import {test} from "node:test";
import assert from "node:assert/strict";
import {DeviceRegistry} from "../server/devices/registry";
import {queryRecordingState} from "../server/devices/client";

test("预登记不算上线，静默待机探测成功后上线，失联后可重新加入",t=>{
  t.mock.timers.enable({apis:["Date"],now:100000});
  const r=new DeviceRegistry();
  r.register({id:"stu-a",baseUrl:"http://mock",memberId:"chen"},false);
  r.sweep();
  assert.equal(r.get("stu-a")?.online,false);
  for(let i=0;i<5;i++){
    t.mock.timers.tick(10000);
    r.heartbeat("stu-a");
    r.sweep();
    assert.equal(r.get("stu-a")?.online,true);
  }
  t.mock.timers.tick(40000);
  r.sweep();
  assert.equal(r.get("stu-a")?.online,true);
  const seen=r.get("stu-a")!.lastSeenAt;
  r.probeFailed("stu-a",seen);
  r.probeFailed("stu-a",seen);
  assert.equal(r.get("stu-a")?.online,true);
  r.probeFailed("stu-a",seen);
  assert.equal(r.get("stu-a")?.online,false);
  r.heartbeat("stu-a");
  assert.equal(r.get("stu-a")?.online,true);
});
test("空闲机器人响应有效，无关的 HTTP 200 不视为已连接",async()=>{
  const probe=(body:object)=>queryRecordingState("http://mock",async()=>Response.json(body));
  assert.equal(await probe({}),null);
  assert.deepEqual(await probe({recording:false}),{recording:false,elapsedMs:0});
});

test("网络心跳不等于接入，退出后仍可探测，重启后可恢复状态",async()=>{
  const r=new DeviceRegistry();
  const deviceId="stu-a";
  r.register({id:deviceId,baseUrl:"http://mock",memberId:"chen"},false);
  r.heartbeat(deviceId);
  assert.ok(!r.get(deviceId)?.joined);
  r.receive({deviceId,eventId:"1",event:"session.join"});
  assert.equal(r.get(deviceId)?.joined,true);
  r.receive({deviceId,eventId:"2",event:"session.leave"});
  r.heartbeat(deviceId);
  assert.equal(r.get(deviceId)?.joined,false);
  assert.equal(r.get(deviceId)?.online,true);
  const status=await queryRecordingState("http://mock",async()=>Response.json({recording:false,joined:true}));
  assert.equal(status?.joined,true);
  r.setJoined(deviceId,status!.joined!);
  assert.equal(r.get(deviceId)?.joined,true);
});
