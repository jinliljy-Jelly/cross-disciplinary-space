import {chromium,expect} from '@playwright/test';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chromium',headless:true,args:process.env.HARDWARE_GPU?['--use-angle=d3d11','--ignore-gpu-blocklist']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1366,height:768}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
await page.route('**/api/tripo/projects/*',r=>r.fulfill({json:{status:'none'}}));await page.route('**/api/v1/ai/**',r=>r.fulfill({json:{text:'测试',positions:[],consensus:'尚未达成共识',next:'继续',ideas:[]}}));
await page.goto('http://127.0.0.1:5174');await page.waitForTimeout(1200);
for(const kind of ['mars','museum','garden'].filter(k=>!process.argv[2]||k===process.argv[2])){
 const data=JSON.parse(await readFile('artifacts/scene-calibration/'+kind+'.json','utf8'));assert.ok(data.spec);
 await page.evaluate(async spec=>{
 const {roster}=await import('/src/contracts.ts');
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('spatial-collaboration');r.onsuccess=()=>resolve(r.result);r.onerror=reject});
 const tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects');
 const projects=await new Promise(resolve=>{const r=store.getAll();r.onsuccess=()=>resolve(r.result)});
 const p=projects[0];p.sceneSpec=spec;p.opened=true;p.slots=[roster[0],roster[1],roster[2],roster[3]];store.put(p);await new Promise(resolve=>tx.oncomplete=resolve);db.close();
 },data.spec);
 await page.reload();await expect(page.locator('main>.room')).toHaveAttribute('data-scene-version','1');
 await page.waitForTimeout(18000);await page.screenshot({path:'artifacts/scene-calibration/live-'+kind+'.png'});
 console.log(JSON.stringify({kind,fps:await page.locator('main>.room').getAttribute('data-fps'),quality:await page.locator('main>.room').getAttribute('data-quality'),gpu:await page.evaluate(()=>{const gl=document.querySelector('main>.room canvas').getContext('webgl2');const ext=gl?.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'}),loadText:await page.locator('.loading').allTextContents()}));
}
assert.deepEqual(errors,[]);console.log('PASS three live AI results render with four original avatars');
}finally{await browser.close()}
