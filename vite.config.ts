import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ["VITE_", "PORT"]);
  return {
    base: env.VITE_DEMO_ONLY === "true" ? "/cross-disciplinary-space/" : "./",
    server: {
      proxy: {
        "/api": {
          target: env.VITE_PROXY_TARGET || `http://127.0.0.1:${env.PORT || 3001}`,
          ws: true,
        },
      },
      port: Number(env.VITE_DEV_PORT || 5173),
      strictPort: true,
    },
    define: {
      "import.meta.env.VITE_BRANCH_TAG": JSON.stringify(
        env.VITE_BRANCH_TAG || "",
      ),
    },
  };
});
