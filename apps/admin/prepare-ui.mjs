// Writes the Nuxt UI templates (node_modules/.nuxt-ui) so typecheck works on a clean checkout,
// before any build or dev server has run. Run from the app directory.
import { resolveConfig } from "vite";

await resolveConfig({ logLevel: "silent" }, "serve", "development");
