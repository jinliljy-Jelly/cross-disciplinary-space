import {mkdir,writeFile} from 'node:fs/promises';
const cases=[
['mars','火星基地','如何支持火星科考团队工作？','火星地表上的科考基地，包含带门窗的舱体、形状各异的碎石、两盏照明灯和一辆六轮勘探小车，背景有设施，人物讨论区保持开阔。'],
['museum','未来博物馆','如何组织跨学科展陈？','温暖的现代博物馆，展墙、展台和由不同部件组合的艺术装置，灯光突出展品，背景与两侧形成展示动线，讨论区保留。'],
['garden','生态交流庭院','如何让植物与设施促进交流？','开放的生态庭院，有不同高度的树木、花池、步道、长椅与廊架，绿色和木色，主体讨论区周围保持开阔。']
];
await mkdir('artifacts/scene-calibration',{recursive:true});
for(const [key,name,topic,description] of cases.filter(c=>!process.argv[2]||process.argv[2].split(',').includes(c[0]))){
const start=Date.now();console.log('Generating',key);
const r=await fetch('http://127.0.0.1:3001/api/v1/ai/scene-compose',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,topic,description,seed:2026,requestId:'calibration-'+key}),signal:AbortSignal.timeout(95000)});
const result=await r.json();await writeFile('artifacts/scene-calibration/'+key+'.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({key,status:r.status,seconds:(Date.now()-start)/1000,title:result.spec?.title,definitions:result.spec?.definitions.length,instances:result.spec?.instances.length,warnings:result.warnings,error:result.error,details:result.details}));
if(!r.ok)process.exitCode=1;
}
