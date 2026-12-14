const member={id:'chen',name:'陈同学',discipline:'精密仪器'};
const topic='机器人小狗如何回应摸头？';
const messages=[
{id:'1',author:member,kind:'statement',text:'建议用舵机带动耳朵，动作幅度要小。'},
{id:'2',author:member,kind:'statement',text:'我们需要先测试噪声和夹手风险，再确定响应速度。'},
{id:'3',author:member,kind:'statement',text:'不赞成增加复杂动作，优先做好安全、清晰的单次反馈。'}
];
console.log('health',await fetch('http://127.0.0.1:3001/api/v1/health').then(r=>r.json()));
for(const task of ['reply','member-summary']){
const start=Date.now();const r=await fetch('http://127.0.0.1:5174/api/v1/ai/'+task,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({member,topic,messages,text:'你建议先验证哪些问题？',discipline:'精密仪器'}),signal:AbortSignal.timeout(50000)});
const result=await r.json();console.log(JSON.stringify({task,status:r.status,seconds:(Date.now()-start)/1000,...result}));
if(!r.ok)process.exitCode=1;
}
