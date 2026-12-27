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
const page=await browser.newPage({viewport:{width:1100,height:760}});
// No network outside the isolated mock service, including browser telemetry.
await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
await page.routeWebSocket("**/*", socket => socket.close());
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
page.setDefaultTimeout(12000);
const click=name=>page.getByRole("button",{name}).first().click();
try{
  await page.goto(base);
  await page.locator("textarea").fill("如何改造图书馆");
  await click("开始讨论");
  await click("建设穹顶");
  await expect(page.getByLabel("穹顶智能调光")).toBeEnabled({timeout:100000});
  await click("穹顶智能调光");
  await expect(page.getByLabel("穹顶智能调光")).toHaveAttribute("aria-pressed","true");
  await click("拆除穹顶");
  await page.getByRole("button",{name:"建设穹顶"}).waitFor({timeout:90000});
  console.log("dome OK");
  await page.locator(".student-trigger").first().click();
  await page.getByLabel("自己的发言").fill("观察接口");
  await page.locator(".student-panel button[type=submit]").click();
  await page.locator(".speech-body").filter({hasText:"模拟讲解"}).waitFor({timeout:20000});
  await click("发言记录");
  await expect(page.getByText("导出 TXT")).toBeVisible();
  await expect(page.getByText("清空记录")).toBeVisible();
  await page.goto(base+"/?screen=public");
  await page.locator(".project-control").waitFor();
  await expect(page.locator(".project-control")).not.toContainText("如何改造图书馆");
  await click("切换项目");
  await click("切换至教学讨论");
  await expect(page.locator("input[name=projectName]")).toHaveValue("如何改造图书馆");
  expect(errors).toEqual([]);
  console.log("teaching + public screen OK",calls);
}finally{console.log(errors);await browser.close();await app.close()}
