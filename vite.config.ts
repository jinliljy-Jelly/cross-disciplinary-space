import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    base: env.VITE_DEMO_ONLY === "true" ? "/cross-disciplinary-space/" : "./",
    server: { proxy: { "/api": "http://127.0.0.1:3001" } },
  };
});
