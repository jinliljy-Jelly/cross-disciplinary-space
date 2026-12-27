import { DEMO_ONLY, MARS_SHOW } from "./config";

// 各套界面互斥加载，避免重复订阅同一设备或互相覆盖样式。
if (MARS_SHOW) void import("./show/main");
else if (DEMO_ONLY || new URLSearchParams(location.search).get("screen") === "public")
  void import("./main");
else
  void import("./teaching/main");
