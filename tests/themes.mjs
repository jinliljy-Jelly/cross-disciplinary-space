import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage({viewport:{width:1303,height:1065}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
try{
 await p.route('**/api/v1/ai/**',r=>r.fulfill({json:r.request().url().endsWith('/scene')?{name:'生态工作室',environment:'studio',sky:'#dcebe2',ground:'#b4c9ba',wall:'#f3f7f4',accent:'#679e7d',centralObject:'prototype',props:['plants','screens']}:r.request().url().endsWith('/summary')?{positions:[],consensus:'尚未达成共识',next:'测试'}:r.request().url().endsWith('/ideas')?{ideas:[]}:{text:'测试观点。'}}));
 await p.goto(process.env.TEST_URL||'http://127.0.0.1:5174');
 await p.getByRole('button',{name:'切换项目⌄'}).click();await p.getByRole('button',{name:'＋ 新建项目'}).click();
 await p.locator('.modal input').fill('火星探索');await p.locator('.modal textarea').fill('火星基地如何导航？');
 await p.getByRole('radio',{name:/火星基地/}).click();await p.getByRole('button',{name:'创建并进入 ↗'}).click();
 await expect(p.locator('.project-control')).toContainText('火星探索');await p.waitForTimeout(2500);await p.screenshot({path:'theme-mars.png'});
 await p.reload();await p.getByRole('button',{name:'切换项目⌄'}).click();await p.locator('.project-menu button').filter({hasText:'火星探索'}).click({button:'right'});await p.getByRole('menuitem',{name:'编辑项目',exact:true}).click();
 await expect(p.getByRole('radio',{name:/火星基地/})).toHaveAttribute('aria-checked','true');
 await p.getByRole('radio',{name:/结合项目内容创建场景/}).click();await p.locator('.modal input').fill('生态交流');await p.getByRole('button',{name:'保存修改'}).click();
 await expect(p.locator('.scrim')).toHaveCount(0);await p.waitForTimeout(500);await p.reload();
 await p.getByRole('button',{name:'切换项目⌄'}).click();await p.locator('.project-menu button').filter({hasText:'生态交流'}).click({button:'right'});await p.getByRole('menuitem',{name:'编辑项目',exact:true}).click();await expect(p.getByRole('radio',{name:/结合项目内容创建场景/})).toHaveAttribute('aria-checked','true');
 assert.deepEqual(errors,[]);console.log('PASS presets, create, edit, generated config, persistence and no page errors');
}finally{await b.close()}
const r=await fetch('http://127.0.0.1:3001/api/v1/ai/scene',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'生态校园交流空间',topic:'如何通过植物与设施促进跨学科讨论？',messages:[]})});
console.log('Live scene API',r.status,await r.json());assert.equal(r.status,200);
