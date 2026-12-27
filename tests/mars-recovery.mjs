import {fork} from "node:child_process";
import {once} from "node:events";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
const server=fork("scripts/keep-mars.mjs",[],{env:{...process.env,MARS_PORT:"15194"}});
async function verify(){
 const [pid]=await once(server,"message",{signal:AbortSignal.timeout(10000)});
 for(let i=0;i<30;i++){
   await sleep(150);
   try{
     const r=await fetch("http://127.0.0.1:15194/show-health");
     if((await r.json()).pid===pid)return pid;
   }catch{}
 }
 throw Error("test server did not start");
}
try{
 const first=await verify();
 process.kill(first);
 const second=await verify();
 assert.notEqual(first,second);
 console.log("recovery verified",first,second);
}finally{server.disconnect()}
