import { nuxtUiCspPlugin, nuxtUiOptions } from "@chatbot-ai/ui/vite";
import ui from "@nuxt/ui/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [nuxtUiCspPlugin(), vue(), ui({ ...nuxtUiOptions, colorMode: false })],
  test: { environment: "jsdom" },
});
