// 生成"状态总览"图：6 种表情 + 3 种模式，尺寸与真机一致（320×240）
// 严格按 default skin eyes.cpp / mouth.cpp 的公式绘制
import { chromium } from "@playwright/test";
import { resolve } from "node:path";

const url = "file:///" + resolve("demo/stackchan-simulator.html").replace(/\\/g, "/");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1200 } });
await page.goto(url);

const emos = [
  ["neutral", "中性 Neutral", "全睁，常态"],
  ["happy", "开心 Happy", "眼角上挑 15.5°"],
  ["doubt", "疑惑 Doubt", "微闭，思考中"],
  ["sleepy", "犯困 Sleepy", "遮住大半，几乎闭眼"],
  ["sad", "失落 Sad", "眼角下垂 4°"],
  ["angry", "生气 Angry", "眼角下压 4.5°"],
];

await page.setContent(`
<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
body{margin:0;padding:24px;background:#0e1216;color:#e8e4dd;font-family:system-ui,"Microsoft YaHei",sans-serif}
h1{font-size:17px;margin:0 0 4px}
.sub{color:#8b949e;font-size:12px;margin-bottom:18px;line-height:1.6}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.cell{background:#161c22;border:1px solid #2a323b;border-radius:10px;padding:10px}
.cap{font-size:12px;margin-bottom:8px}
.cap b{font-size:13px}
.cap span{color:#8b949e;margin-left:6px}
.shot{width:320px;height:240px;border-radius:6px;overflow:hidden;background:#fff}
.shot svg{display:block;width:320px;height:240px}
.note{margin-top:18px;padding:12px 14px;background:#1c2329;border-left:3px solid #d08770;
  border-radius:6px;font-size:12px;line-height:1.8;color:#c9d1d9}
.note b{color:#d08770}
</style></head><body>
<h1>StackChan 表情与状态对照</h1>
<div class="sub">严格按固件 default skin 的眼睛几何绘制（眼睛直径 20px，眼睑按 setWeight 滑下遮挡），尺寸与真机一致 320×240。</div>
<div class="grid" id="g"></div>
<div class="note">
<b>按源码还原后发现的真实局限：</b>
Happy(72) / Angry(70) / Doubt(75) 的 weight 只差 1~2px 遮挡，肉眼几乎分辨不出；
真正区分它们的是 <code>rotation</code>（眼角倾斜 ±4°~15.5°），幅度也很小。
若要让表情更明显，需要在固件里<b>放大 rotation 参数</b>，或给不同表情配不同的眼睑形状。
</div>
<script>
const EMOTION={neutral:{w:100,r:0},happy:{w:72,r:155},angry:{w:70,r:45},
  sad:{w:70,r:-40},doubt:{w:75,r:0},sleepy:{w:35,r:-5}};
const map=(v,a,b,c,d)=>c+(v-a)/(b-a)*(d-c);
const DIA=20;
function eyes(emo){
  const E=EMOTION[emo]; let out="";
  [-1,1].forEach((side,i)=>{
    const px=160+side*70, py=120-16;
    const cover=DIA*(1-E.w/100);
    const rot=side===1?E.r/10:-E.r/10;
    const cid="c"+emo+i;
    out+=\`<g transform="translate(\${px},\${py}) rotate(\${rot})">\`
      + \`<clipPath id="\${cid}"><circle r="\${DIA/2}"/></clipPath>\`
      + \`<circle r="\${DIA/2}" fill="#000"/>\`;
    if(cover>0.3) out+=\`<rect x="\${-DIA/2}" y="\${-DIA/2}" width="\${DIA}" height="\${cover}" fill="#fff" clip-path="url(#\${cid})"/>\`;
    out+="</g>";
  });
  return out;
}
function mouth(w=0){
  const W=map(w,0,100,90,60), H=map(w,0,100,6,50), R=map(w,0,100,0,16);
  return \`<rect x="\${160-W/2}" y="\${146-H/2}" width="\${W}" height="\${H}" rx="\${R}" fill="#000"/>\`;
}
function btn(x,y,w,h,label){
  return \`<g><rect x="\${x}" y="\${y}" width="\${w}" height="\${h}" rx="9" fill="#111"/>
  <text x="\${x+w/2}" y="\${y+h/2+5}" text-anchor="middle" font-size="14" fill="#fff" font-family="system-ui">\${label}</text></g>\`;
}
const status=(t)=> \`<rect x="0" y="0" width="320" height="28" fill="#f5f5f5"/>
  <text x="10" y="19" font-size="12" fill="#444">学生甲</text>
  <circle cx="300" cy="14" r="4" fill="#3fb950"/>\`;

const cells=[
  ...${JSON.stringify(emos)}.map(([k,name,desc])=>({
    name,desc,svg:\`<svg viewBox="0 0 320 240"><rect width="320" height="240" fill="#fff"/>
      \${eyes(k)}\${mouth(0)}\${status()}
      \${btn(12,178,144,37,"🎤 说话")}\${btn(164,178,144,37,"🤖 让 agent")}</svg>\`
  })),
  {name:"录音中",desc:"REC + 倒计时 + 音量条 + 嘴起伏",svg:\`<svg viewBox="0 0 320 240"><rect width="320" height="240" fill="#fff"/>
    \${eyes("neutral")}\${mouth(30)}
    <rect x="0" y="0" width="320" height="28" fill="#fafafa"/>
    <circle cx="16" cy="14" r="5" fill="#f85149"/>
    <text x="30" y="19" font-size="14" font-weight="600" fill="#111">REC</text>
    <text x="70" y="19" font-size="14" fill="#111">11.2s</text>
    <text x="150" y="19" font-size="13" font-weight="600" fill="#d08770">还剩 4s</text>
    \${(()=>{let b="";for(let i=0;i<24;i++){const cx=20+i*11.6;const c=1-Math.abs(i-12)/12;
      const h=Math.max(3,c*18);b+=\`<rect x="\${cx}" y="\${128-h/2}" width="8" height="\${h}" rx="1.5" fill="#f85149" opacity="\${0.35+c*0.65}"/>\`}return b})()}
    \${btn(60,185,200,40,"⏹ 松手结束")}</svg>\`},
  {name:"草稿态",desc:"脸完全让位，正文区 130px 可放 6 行",svg:\`<svg viewBox="0 0 320 240"><rect width="320" height="240" fill="#fff"/>
    <rect x="0" y="0" width="320" height="32" fill="#f5f5f5"/>
    <text x="10" y="21" font-size="13" font-weight="600" fill="#111">🤖 陈同学 的草稿</text>
    <text x="298" y="21" text-anchor="end" font-size="12" fill="#555">1/2 ›</text>
    <text x="16" y="54" font-size="16" fill="#111" font-family="system-ui">可以先把舵机的转动角度限制在</text>
    <text x="16" y="75" font-size="16" fill="#111" font-family="system-ui">正负六十度之间，这样既能让耳朵</text>
    <text x="16" y="96" font-size="16" fill="#111" font-family="system-ui">回应摸头，又不会因为摆动幅度过</text>
    <text x="16" y="117" font-size="16" fill="#111" font-family="system-ui">大而碰到旁边的设备。</text>
    \${btn(20,180,130,40,"✎ 修改")}\${btn(170,180,130,40,"✓ 发送")}</svg>\`}
];
document.getElementById("g").innerHTML=cells.map(c=>\`<div class="cell">
  <div class="cap"><b>\${c.name}</b><span>\${c.desc}</span></div>
  <div class="shot">\${c.svg}</div></div>\`).join("");
</script></body></html>`);

await page.waitForTimeout(500);
await page.screenshot({ path: "demo/shots/00-overview.png", fullPage: true });
console.log("已生成 demo/shots/00-overview.png");
await browser.close();
