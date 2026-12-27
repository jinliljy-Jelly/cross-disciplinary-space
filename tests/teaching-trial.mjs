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
await page.routeWebSocket("**/*", socket => socket.close());
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
page.setDefaultTimeout(12000);
const click=name=>page.getByRole("button",{name}).first().click();
try{
  await page.goto(base+"/?screen=trial");
  await page.locator("textarea").fill("如何改造图书馆");
  await click("开始讨论");
  await page.locator(".loading").waitFor({state:"hidden"});
  await page.locator(".profile-link").first().dispatchEvent("pointerover",{pointerType:"mouse"});
  await page.locator(".reading-header button[aria-pressed=false]").click();
  await expect(page.locator(".reading-header button[aria-pressed=true]")).toBeVisible();
  await click("关闭气泡");
  await click("会议摘要");
  await expect(page.locator(".summary")).toContainText("分歧");
  await click("关闭气泡");
  await page.locator(".student-trigger[aria-expanded]").first().click();
  await page.getByLabel("自己的发言").fill("观察接口");
  await page.getByLabel("自己的发言").press("Enter");
  await page.locator(".speech-body").filter({hasText:"模拟讲解"}).waitFor({timeout:20000});
  await click("切换项目");
  await click("返回原界面");
  await expect(page.locator(".teaching-trial")).toHaveCount(0);
  await click("发言记录");
  await expect(page.getByText("观察接口",{exact:true}).first()).toBeVisible();
  expect(errors).toEqual([]);
  console.log("trial OK",calls);
}finally{console.log(errors);await browser.close();await app.close()}
