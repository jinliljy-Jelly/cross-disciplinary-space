import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'chromium',headless:true});const p=await b.newPage({viewport:{width:1303,height:1065}});
try{
 await p.goto(process.env.TEST_URL||'http://127.0.0.1:5174');await p.waitForTimeout(4000);
 const marker=p.locator('.slot-0');const initial=await marker.boundingBox();
 await p.mouse.move(650,400);await p.mouse.down();await p.mouse.move(850,440,{steps:15});await p.mouse.up();await p.waitForTimeout(1000);
 const rotated=await marker.boundingBox();assert.ok(Math.abs(rotated.x-initial.x)>20);
 await expect(p.locator('.scrim')).toHaveCount(0);
 await p.mouse.move(650,850);await p.mouse.wheel(0,-500);await p.waitForTimeout(1000);
 const zoomed=await marker.boundingBox();console.log({initial,rotated,zoomed});assert.ok(Math.hypot(zoomed.x-rotated.x,zoomed.y-rotated.y)>3);
 await p.getByRole('button',{name:'视角复位',exact:true}).click();await p.waitForTimeout(1000);
 const reset=await marker.boundingBox();assert.ok(Math.abs(reset.x-initial.x)<2);
 console.log('PASS camera drag, zoom, drag does not open member dialog, reset');
}finally{await b.close()}
