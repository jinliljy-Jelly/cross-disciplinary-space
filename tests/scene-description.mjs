import {chromium,expect} from '@playwright/test';import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage();let sceneBody;let posts=0;
try{
await p.route('**/api/tripo/projects/*',async r=>{if(r.request().method()==='POST')posts++;await r.fulfill({json:{status:'none'}})});
await p.route('**/api/v1/ai/**',async r=>{
 if(r.request().url().endsWith('/scene')){sceneBody=r.request().postDataJSON();await r.fulfill({json:{name:'展览空间',environment:'studio',sky:'#eeeeee',ground:'#dddddd',wall:'#ffffff',accent:'#9988bb',centralObject:'prototype',props:[]}})}
 else await r.fulfill({json:{text:'测试',positions:[],consensus:'尚未达成共识',next:'继续',ideas:[]}});
});
await p.goto('http://127.0.0.1:5174');await p.getByRole('button',{name:'切换项目⌄'}).click();await p.getByRole('button',{name:'＋ 新建项目'}).click();
await expect(p.getByLabel('场景描述',{exact:true})).toHaveCount(0);
await p.locator('.modal input').fill('博物馆设计');await p.locator('.modal textarea').fill('如何组织展陈？');
await p.getByRole('radio',{name:/结合项目内容创建场景/}).click();
await expect(p.getByLabel('场景描述',{exact:true})).toHaveValue(/博物馆设计.*如何组织展陈/);
await p.getByLabel('场景描述',{exact:true}).fill('蓝色展馆，中央放置可交互的展览装置');
await p.getByRole('radio',{name:/讨论教室/}).click();await expect(p.getByLabel('场景描述',{exact:true})).toHaveCount(0);
await p.getByRole('radio',{name:/结合项目内容创建场景/}).click();await expect(p.getByLabel('场景描述',{exact:true})).toHaveValue('蓝色展馆，中央放置可交互的展览装置');
await p.getByRole('button',{name:'创建并进入 ↗'}).click();await expect(p.locator('.scrim')).toHaveCount(0);
assert.equal(sceneBody.sceneDescription,'蓝色展馆，中央放置可交互的展览装置');
await p.waitForTimeout(300);await p.reload();await p.getByRole('button',{name:'切换项目⌄'}).click();await p.locator('.project-menu button').filter({hasText:'博物馆设计'}).click({button:'right'});await p.getByRole('menuitem',{name:'编辑项目',exact:true}).click();
await expect(p.getByLabel('场景描述',{exact:true})).toHaveValue('蓝色展馆，中央放置可交互的展览装置');assert.equal(posts,0);
console.log('PASS conditional description, preset from project, editable, saved, restored, no paid generation');
}finally{await b.close()}
