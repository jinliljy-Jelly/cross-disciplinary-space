import {chromium,expect} from '@playwright/test';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage({viewport:{width:1303,height:1065}});
try{
await p.goto(process.env.TEST_URL||'http://127.0.0.1:5174');await p.waitForTimeout(14000);
await p.mouse.move(470,510);
await expect(p.locator('.speech-1 input')).toBeVisible();
await expect(p.locator('.role-profile')).toHaveCount(0);
const name = p.locator('.slot-1 .identity');
const menu = p.getByRole('button', {name: '管理A 同学'});
const card = p.locator('.role-profile');
await expect(menu).toHaveCSS('opacity', '0');
await name.hover();
await expect(menu).toHaveCSS('opacity', '1');
await expect(card.locator('h2')).toHaveText('A 同学');
await name.click();
await card.hover();
await card.getByRole('button', {name: /Pluto/}).click();
await expect(card.locator('h2')).toHaveText('Pluto');
await p.mouse.move(650,850);
await expect(card).toBeVisible();
await p.keyboard.press("Escape");
await expect(card).toHaveCount(0);
await name.hover();
await menu.click();
await expect(p.locator('.modal h2')).toHaveText('管理成员');
await expect(card).toHaveCount(0);
console.log("PASS body hover, temporary profile and member management");
}finally{await b.close()}
