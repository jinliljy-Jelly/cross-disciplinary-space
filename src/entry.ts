import { MARS_SHOW } from "./config";

// 同一页只挂载一套讨论界面，避免两个设备桥争抢发言。
if (MARS_SHOW) void import("./show/main");
else void import("./main");
