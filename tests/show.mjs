import Fastify from "fastify";
import serve from "@fastify/static";
import {resolve} from "node:path";
import {chromium, expect} from "@playwright/test";
const app=Fastify();
await app.register(serve,{root:resolve("dist")});
const calls=[];
app.post("/api/v1/:flow/:task",async req=>{
  calls.push(req.params.flow+"/"+req.params.task);
  return {speakers:["zhou"],mentioned:[],text:"模拟讲解。",positions:[],ideas:[],consensus:"尚未达成共识",next:""};
});
app.get("/api/tripo/projects/:id",async()=>({status:"none"}));
const base=await app.listen({port:0,host:"127.0.0.1"});
const browser=await chromium.launch({args:["--enable-unsafe-swiftshader","--disable-background-networking","--disable-component-update","--disable-sync","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
const page=await browser.newPage({viewport:{width:1280,height:800}});
// No network outside the isolated mock service, including browser telemetry.
await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
let ws,bind;
await page.routeWebSocket("**/*",socket=>{
  ws=socket; socket.onMessage(data=>{const msg=JSON.parse(data);if(msg.kind==="bind")bind=msg;else console.log(msg.kind)});
});
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
page.setDefaultTimeout(12000);
const click=name=>page.getByRole("button",{name}).first().click();
const step=async n=>expect(page.locator(".cuebar .purple").first()).toHaveText("脚本演示 · "+n+"/16",{timeout:20000});
const go=async n=>{await click("场控");await page.getByLabel("定位发言").selectOption(String(n));await step(n)};
try{
 await page.goto(base+"?screen=show");
 await step(0);
 await page.locator(".loading").waitFor({state:"hidden",timeout:50000});
 await page.locator(".slot-2 .identity").press("ArrowUp");
 const input=page.locator(".speech-2 input[type=text]");
 await input.fill("我们从功能开始讨论吧");
 await input.press("Enter");
 await step(1);
 console.log("web OK");
 await click("收起本句");
 const emit=(memberId,event,requestId,text)=>ws.send(JSON.stringify({...bind,kind:"student",memberId,event,requestId,text}));
 emit("chen","recording","show1");emit("chen","transcribing","show1");emit("chen","sent","show1","先定六个人，时间半年");
 await step(2);await click("收起本句");

 await step(3);await click("收起本句");emit("lin","generate","show2");await step(4);
 await click("会议纪要");
 await expect(page.locator(".summary")).toContainText("先定六个人");
 await expect(page.locator(".summary")).not.toContainText("气膜体育馆");
 await click("关闭气泡");await click("收起本句");
 console.log("device + auto + summary OK");
 await go(9);await step(10);
 await expect(page.getByLabel("穹顶智能调光")).toBeEnabled({timeout:110000});
 console.log("dome OK");
 if(await page.getByText("收起本句").count())await click("收起本句");
 await go(13);await step(14);
 await expect(page.getByLabel("穹顶智能调光")).toHaveAttribute("aria-pressed","true");
 await click("场控");
 page.once("dialog",d=>d.accept());
 await click("重新开始");await step(0);
 await expect(page.getByRole("button",{name:"建设穹顶"})).toBeEnabled({timeout:110000});
 expect(calls).toEqual([]);expect(errors).toEqual([]);
 console.log("glass + reset OK");
} finally {console.log(errors);await browser.close();await app.close()}
