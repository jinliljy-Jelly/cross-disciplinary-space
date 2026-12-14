import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage({viewport:{width:1303,height:1065}});
try{
await p.goto(process.env.TEST_URL||'http://127.0.0.1:5174');await p.waitForTimeout(14000);
await p.evaluate(async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('spatial-collaboration');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const tx=db.transaction('projects','readwrite');const store=tx.objectStore('projects');const all=await new Promise(resolve=>{const r=store.getAll();r.onsuccess=()=>resolve(r.result)});
 const project=all[0];const author=project.slots.find(m=>m?.id==='chen');project.messages=Array.from({length:7},(_,i)=>({id:'m'+i,author,text:'第'+i+'次发言：建议先验证方案。',kind:i===6?'explanation':'statement'}));
 store.put(project);await new Promise(resolve=>tx.oncomplete=resolve);db.close();
});
let calls=0;
await p.route('**/api/v1/ai/member-summary',async route=>{
 calls++;const body=route.request().postDataJSON();assert.equal(body.messages.length,7);assert.ok(body.messages.every(m=>m.author.id==='chen'));
 await route.fulfill({json:{text:'主张先验证方案可行性，再确定具体实现。'}});
});
await p.reload();await p.waitForTimeout(2500);
await p.mouse.move(470,510);
await expect(p.locator('.member-summary')).toContainText('主张先验证方案可行性');
await expect(p.locator('.member-summary li')).toHaveCount(0);
await p.mouse.move(650,850);await expect(p.locator('.member-summary')).toHaveCount(0);
await p.mouse.move(470,510);await expect(p.locator('.member-summary')).toContainText('主张先验证方案可行性');
assert.equal(calls,1);console.log('PASS all 7 messages sent, concise AI result, same bubble, cached on repeated hover');
}finally{await b.close()}
