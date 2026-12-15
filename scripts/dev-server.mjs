import { spawn } from "node:child_process";
import net from "node:net";

// 用法: node scripts/dev-server.mjs <分支标签> <前端端口> <后端端口>
// 同时启动后端(PORT)与前端(VITE_DEV_PORT/VITE_PROXY_TARGET/VITE_BRANCH_TAG),
// 端口被占用时直接报错退出,避免自动换号造成版本混淆。
const [tag, fePort, bePort] = process.argv.slice(2);
if (!tag || !fePort || !bePort) {
  console.error("用法: node scripts/dev-server.mjs <分支标签> <前端端口> <后端端口>");
  process.exit(1);
}
function free(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(Number(port), "127.0.0.1");
  });
}
for (const [name, port] of [
  ["前端", fePort],
  ["后端", bePort],
]) {
  if (!(await free(port))) {
    console.error(`${name}端口 ${port} 已被占用,请先释放或更换端口(不自动换号)。`);
    process.exit(1);
  }
}
const env = {
  ...process.env,
  PORT: bePort,
  VITE_DEV_PORT: fePort,
  VITE_PROXY_TARGET: `http://127.0.0.1:${bePort}`,
  VITE_BRANCH_TAG: `DEV·${tag}`,
};
const procs = [];
function run(cmd, args) {
  const p = spawn(cmd, args, {
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  procs.push(p);
  p.on("exit", (code) => {
    if (code) {
      procs.forEach((q) => q.kill());
      process.exit(code);
    }
  });
}
console.log(`启动 ${tag}:前端 http://127.0.0.1:${fePort} · 后端 ${bePort}`);
run("npx", ["tsx", "--env-file-if-exists=.env", "server/index.ts"]);
run("npx", ["vite", "--host", "127.0.0.1"]);
process.on("SIGINT", () => {
  procs.forEach((q) => q.kill());
  process.exit(0);
});
