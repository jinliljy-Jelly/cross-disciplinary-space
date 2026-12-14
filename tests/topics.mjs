import {chromium,expect} from '@playwright/test';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage({viewport:{width:1303,height:1065}});
const errors=[];p.on('pageerror',e=>errors.push(e.message));
try{
 await p.goto(process.env.TEST_URL||'http://127.0.0.1:5174');await p.waitForTimeout(14000);
 const positions=await p.evaluate(()=>['.project-control','.topic-trigger','.header-right'].map(x=>document.querySelector(x).getBoundingClientRect().top));
 if(Math.max(...positions)-Math.min(...positions)>1)throw Error('top alignment failed');
 await p.getByRole('button',{name:'切换讨论问题'}).click();await p.getByRole('button',{name:'＋ 新增问题'}).click();
 await p.getByLabel('新的讨论问题').fill('如何设计耳朵的反馈？');await p.getByRole('button',{name:'新增并切换'}).click();
 await expect(p.locator('.topic-trigger')).toContainText('如何设计耳朵的反馈？');
 await p.getByRole('button',{name:'发言记录 ☰'}).click();await expect(p.locator('.records article')).toHaveCount(0);
 await p.getByRole('button',{name:'收起 ×'}).click();
 await p.getByRole('button',{name:'切换讨论问题'}).click();await p.locator('.topic-menu button').filter({hasText:'小狗怎样回应摸头才自然？'}).click();
 await p.getByRole('button',{name:'发言记录 ☰'}).click();await expect(p.locator('.records article')).toHaveCount(2);
 await p.getByRole('button',{name:'收起 ×'}).click();
 await p.getByRole('button',{name:'切换讨论问题'}).click();await p.locator('.topic-menu button').filter({hasText:'如何设计耳朵的反馈？'}).click();
 await p.waitForTimeout(300);await p.reload();await expect(p.locator('.topic-trigger')).toContainText('如何设计耳朵的反馈？');
 if(errors.length)throw Error(errors.join(' | '));
 console.log('PASS aligned header, create topic, independent history, switch, refresh');
}finally{await b.close()}
