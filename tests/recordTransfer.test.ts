import {test} from "node:test";
import assert from "node:assert/strict";
import {fetchRecording} from "../server/devices/client";

test("连接被拒后仅补一次请求", async () => {
  let count = 0;
  const result = await fetchRecording("http://robot", async () => {
    if (++count === 1) throw new Error("connect", {cause:{code:"ECONNREFUSED"}});
    return new Response(new Uint8Array(100));
  });
  assert.ok(result.ok);
  assert.equal(count,2);
});

test("录音残包不能送去转写或重复停止", async () => {
  let count = 0;
  const result = await fetchRecording("http://robot", async () => {
    count++;
    return new Response(new Uint8Array(80),{headers:{"content-length":"100"}});
  });
  assert.ok(!result.ok);
  assert.equal(count,1);
});

test("传输有进度就续期，停滞时中止且不重复取音", async () => {
  for (const stall of [false,true]) {
    let count = 0;
    const result = await fetchRecording("http://robot", async (_,opts) => {
      count++;
      return new Response(new ReadableStream({
        start(c){
          opts?.signal?.addEventListener("abort",()=>c.error(new Error("aborted")));
          c.enqueue(new Uint8Array(60));
          if (!stall) {
            setTimeout(()=>c.enqueue(new Uint8Array(60)),60);
            setTimeout(()=>c.close(),150);
          }
        },
      }));
    },1000,120);
    assert.equal(result.ok,!stall);
    assert.equal(count,1);
  }
});
