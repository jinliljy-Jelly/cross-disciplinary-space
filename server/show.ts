import { createConnection } from "node:net";

// 在初始化任何服务前隔离拍摄进程，不修改 .env 或普通 server 的设置。
delete process.env.AI_API_KEY;
delete process.env.TRIPO_API_KEY;
process.env.PORT = "3001";
// 拍摄时，预登记的 IP 要收到设备的心跳或点击后才显示在线。
if (process.env.DEVICE_AUTOREGISTER !== "off")
  process.env.DEVICE_AUTOREGISTER = "standby";

// 先检查 3001，避免在另一个服务使用该端口时启动设备回调桥。
function voicePortFree() {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port: 3001 });
    function finish(free: boolean) {
      socket.destroy();
      resolve(free);
    }
    socket.once("connect", () => finish(false));
    socket.once("error", (err: NodeJS.ErrnoException) =>
      finish(err.code === "ECONNREFUSED"),
    );
    socket.setTimeout(4500, () => finish(false));
  });
}

if (process.argv.includes("--auto")) {
  // 启动窗口被关闭或守护进程重启页面时，父进程的 IPC 管道会断开。
  process.once("disconnect", () => process.exit(0));
  if (!process.connected) process.exit(0);
  const { engineFromEnv } = await import("./devices/asr");
  if (!engineFromEnv().available() || !(await voicePortFree())) process.exit(0);
  process.env.HOST = "127.0.0.1";
}

await import("./index");
