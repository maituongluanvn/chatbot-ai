import { nuxtUiCspPlugin, nuxtUiOptions } from "@chatbot-ai/ui/vite";
import ui from "@nuxt/ui/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [nuxtUiCspPlugin(), vue(), ui(nuxtUiOptions)],
  ssr: {
    noExternal: ["@chatbot-ai/shared"],
  },
  server: {
    host: process.env.DEV_HOST || "127.0.0.1",
    port: Number(process.env.ADMIN_PORT || 5174),
    strictPort: true,
    watch: { usePolling: process.env.WATCH_POLLING === "true" },
    proxy: {
      "/api": "http://127.0.0.1:8788",
    },
  },
  build: {
    rollupOptions: {
      external: [],
    },
  },
});
