import { defineConfig } from "vitest/config";
import { getViteConfig } from "@cloudflare/vitest-plugin";

export default defineConfig(
  getViteConfig({
    test: {
      globals: true,
      environment: "cloudflare",
    },
  })
);
