import { nuxtUiCspPlugin, nuxtUiOptions } from "@chatbot-ai/ui/vite";
import ui from "@nuxt/ui/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [nuxtUiCspPlugin(), vue(), ui({ ...nuxtUiOptions, colorMode: false })],
  ssr: {
    noExternal: ["@chatbot-ai/shared"],
  },
  server: {
    host: process.env.DEV_HOST || "127.0.0.1",
    port: Number(process.env.CHAT_PORT || 5173),
    strictPort: true,
    watch: { usePolling: process.env.WATCH_POLLING === "true" },
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/agents": {
        target: "http://127.0.0.1:8787",
        ws: true,
      },
    },
  },
  build: {
    rollupOptions: {
      external: [],
    },
  },
});
