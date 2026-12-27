import { DEMO_ONLY } from "./config";

// 两套界面互斥加载，避免重复订阅同一设备或互相覆盖样式。
if (DEMO_ONLY || new URLSearchParams(location.search).get("screen") === "public")
  void import("./main");
else
  void import("./teaching/main");
