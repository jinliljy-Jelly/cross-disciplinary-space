import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
const url = "http://127.0.0.1:5194/?screen=show";
for (let i = 0; i < 25; i++) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(800) });
    if (res.ok && (await res.text()).includes("共构")) {
      const child = spawn("cmd.exe", ["/d", "/c", "start", "", url], {
        windowsHide: true,
        stdio: "ignore",
      });
      child.on("error", () => console.error("Open " + url));
      break;
    }
  } catch {}
  await wait(350);
}
