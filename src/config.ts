// Enabled only for the public static demo build.
export const DEMO_ONLY = import.meta.env?.VITE_DEMO_ONLY === "true";

// 拍摄版与是否启用设备服务相互独立。Pages 仅模拟录音，禁用麦克风与设备连接。
export const MARS_SHOW = typeof location !== "undefined" &&
  (new URLSearchParams(location.search).get("screen") ?? (location.port === "5194" ? "show" : "public")) === "show";
