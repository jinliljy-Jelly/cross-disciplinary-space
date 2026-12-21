// 验证：录音识别结果能否推到网页。
// 用法：node scripts/verify-transcript.mjs
// 连上网页端的 WebSocket（等同浏览器），然后等一条 transcript 消息。
const url = "ws://127.0.0.1:3001/api/v1/devices/ws";

const ws = new WebSocket(url);
const got = [];
const timeoutMs = Number(process.env.WAIT_MS || 45000);

ws.addEventListener("open", () => {
  console.log("已连上设备 WebSocket，等识别结果…");
});

ws.addEventListener("message", (ev) => {
  let msg;
  try {
    msg = JSON.parse(String(ev.data));
  } catch {
    return;
  }
  if (msg.kind === "snapshot") {
    console.log(`[snapshot] 设备 ${msg.devices?.length ?? 0} 台，录音中: ${msg.recordingDeviceId ?? "无"}`);
    return;
  }
  if (msg.kind === "device.state") return;
  console.log("[收到]", JSON.stringify(msg));
  if (msg.kind === "transcript" || msg.kind === "transcriptFailed") {
    got.push(msg);
  }
});

setTimeout(() => {
  ws.close();
  if (got.length === 0) {
    console.log("✗ 超时：没有收到 transcript");
    process.exit(1);
  }
  const t = got[0];
  console.log(t.kind === "transcript" ? `✓ 收到转写：「${t.text}」` : `✗ 识别失败：${t.message}`);
  process.exit(t.kind === "transcript" ? 0 : 1);
}, timeoutMs);
