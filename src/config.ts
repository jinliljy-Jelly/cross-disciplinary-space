// Enabled only for the public static demo build.
export const DEMO_ONLY = import.meta.env?.VITE_DEMO_ONLY === "true";

export const LIVE = !DEMO_ONLY && typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("mode")==="live";
