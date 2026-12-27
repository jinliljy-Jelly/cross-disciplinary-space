// Enabled only for the public static demo build.
export const DEMO_ONLY = import.meta.env?.VITE_DEMO_ONLY === "true";

export const MARS_SHOW = !DEMO_ONLY && typeof location !== "undefined" &&
  (location.port === "5194" || new URLSearchParams(location.search).get("screen") === "show");
