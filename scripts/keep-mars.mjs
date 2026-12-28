import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
const port = Number(process.env.MARS_PORT || 5194);
const url = "http://127.0.0.1:" + port + "/";
const script = fileURLToPath(new URL("./mars-show.mjs", import.meta.url));
let child,
  stopped = false;
const stop = () => {
  stopped = true;
  child?.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
if (process.send) process.on("disconnect", stop);
async function ready() {
  try {
    return (
      (
        await (
          await fetch(url + "show-health", {
            signal: AbortSignal.timeout(1200),
          })
        ).json()
      ).show === "mars"
    );
  } catch {
    return false;
  }
}
while (!stopped) {
  if (await ready()) {
    await sleep(2000);
    continue;
  }
  if (stopped) break;
  child = spawn(process.execPath, [script], {
    stdio: "inherit",
    windowsHide: true,
  });
  const done = once(child, "exit");
  process.send?.(child.pid);
  const [code, signal] = await done;
  child = undefined;
  if (stopped) break;
  console.error(
    new Date().toISOString(),
    "Server stopped:",
    code,
    signal,
    "Retry in 3 seconds.",
  );
  await sleep(3000);
}
