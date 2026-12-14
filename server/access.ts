import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";

const COOKIE = "cds_access";
const MAX_AGE = 30 * 24 * 60 * 60; // 30 days in seconds

function key(): string | null {
  const p = process.env.ACCESS_PASSWORD;
  return p ? p : null;
}

function token(k: string): string {
  return createHmac("sha256", k).update("access-v1").digest("hex");
}

function okCookie(k: string): string {
  return `${COOKIE}=${token(k)}; Max-Age=${MAX_AGE}; Path=/; HttpOnly; SameSite=Lax`;
}

function clearedCookie(): string {
  return `${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`;
}

function authorized(k: string, header: string | undefined): boolean {
  if (!header) return false;
  const expected = token(k);
  const got = header;
  if (got.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  } catch {
    return false;
  }
}

const loginPage = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>共构 · 跨学科讨论空间 - 访问验证</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#101418;color:#e8e4dd}
.card{width:min(92vw,360px);padding:40px 32px;border-radius:14px;
background:#171c22;border:1px solid #2a323b;box-shadow:0 10px 40px rgba(0,0,0,.5)}
h1{margin:0 0 6px;font-size:20px;font-weight:600}
p{margin:0 0 24px;color:#9aa3ad;font-size:14px}
input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:8px;
border:1px solid #2f3841;background:#0d1115;color:#e8e4dd;font-size:15px;outline:none}
input:focus{border-color:#5b8f83}
button{width:100%;margin-top:14px;padding:12px 0;border:none;border-radius:8px;
background:#4d8578;color:#fff;font-size:15px;cursor:pointer}
button:hover{background:#55907f}
.err{margin-top:12px;color:#d08770;font-size:13px;min-height:18px}
</style></head><body>
<div class="card">
<h1>共构 · 跨学科讨论空间</h1>
<p>请输入访问口令</p>
<form id="f">
<input id="p" type="password" autocomplete="current-password" autofocus>
<button type="submit">进入</button>
<div class="err" id="e"></div>
</form>
</div>
<script>
document.getElementById('f').addEventListener('submit',async(ev)=>{
ev.preventDefault();
const e=document.getElementById('e');
e.textContent='';
try{
const r=await fetch('/api/auth/login',{method:'POST',
headers:{'Content-Type':'application/json'},
body:JSON.stringify({password:document.getElementById('p').value})});
if(r.ok){location.href='/';return}
const j=await r.json().catch(()=>({}));
e.textContent=j.error||'口令不正确';
}catch{e.textContent='网络错误，请重试'}
});
</script></body></html>`;

export async function registerAccessGate(app: FastifyInstance) {
  const k = key();
  if (!k) return; // not configured: gate fully disabled

  const attempts = new Map<string, { n: number; t: number }>();

  app.get("/login", async (_req, res) => {
    return res.type("text/html; charset=utf-8").send(loginPage);
  });

  app.post("/api/auth/login", async (req, res) => {
    const now = Date.now();
    const ip = req.ip;
    let c = attempts.get(ip);
    if (!c || now - c.t > 60000) c = { n: 0, t: now };
    if (++c.n > 10) {
      attempts.set(ip, c);
      return res.code(429).send({ error: "尝试过于频繁，请稍后再试" });
    }
    attempts.set(ip, c);
    const body = req.body as { password?: unknown } | undefined;
    const got = typeof body?.password === "string" ? body.password : "";
    const expected = k;
    let match = false;
    if (got.length === expected.length) {
      try {
        match = timingSafeEqual(Buffer.from(got), Buffer.from(expected));
      } catch {
        match = false;
      }
    }
    if (!match) return res.code(401).send({ error: "口令不正确" });
    return res
      .header("set-cookie", okCookie(k))
      .code(200)
      .send({ ok: true });
  });

  app.post("/api/auth/logout", async (_req, res) => {
    return res.header("set-cookie", clearedCookie()).send({ ok: true });
  });

  app.addHook("onRequest", async (req, res) => {
    const url = req.url.split("?")[0];
    // public endpoints
    if (url === "/login") return;
    if (url === "/api/v1/health") return;
    if (url === "/api/auth/login" || url === "/api/auth/logout") return;
    const cookie = req.headers.cookie || "";
    const found = cookie
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(COOKIE + "="));
    const value = found ? found.slice(COOKIE.length + 1) : undefined;
    if (authorized(k, value)) return;
    if (url.startsWith("/api/")) {
      return res.code(401).send({ error: "未登录" });
    }
    return res.redirect("/login");
  });
}
