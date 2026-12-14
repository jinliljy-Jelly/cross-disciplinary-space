import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage();
let posts=0;
try{
 await p.route('**/api/v1/ai/**',r=>r.fulfill({json:{text:'测试。',ideas:[],positions:[],consensus:'尚未达成共识',next:'继续'}}));
 await p.route('**/api/tripo/projects/*',async r=>{
 if(r.request().method()==='POST'){posts++;await r.fulfill({status:429,json:{error:'已达到每日生成上限（默认1个）'}})}
 else await r.fulfill({json:{status:'none'}});
 });
 await p.goto('http://127.0.0.1:5174');await p.waitForTimeout(1000);
 await p.evaluate(async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('spatial-collaboration');r.onsuccess=()=>resolve(r.result);r.onerror=reject});
 const tx=db.transaction('projects','readwrite');const store=tx.objectStore('projects');const projects=await new Promise(resolve=>{const r=store.getAll();r.onsuccess=()=>resolve(r.result)});
 const p=projects[0];p.themeChoice='generated';p.opened=true;store.put(p);await new Promise(resolve=>tx.oncomplete=resolve);db.close();
 });
 await p.reload();await expect(p.getByRole('button',{name:'生成核心模型'})).toBeVisible();assert.equal(posts,0);
 await expect(p.locator('.core-model-status')).toContainText('US$0.40');
 await p.getByRole('button',{name:'生成核心模型'}).click();await expect(p.locator('.core-model-status')).toContainText('已达到每日生成上限');
 assert.equal(posts,1);
 console.log('PASS no automatic generation, visible cost, one explicit submit, daily limit error retained');
}finally{await b.close()}
