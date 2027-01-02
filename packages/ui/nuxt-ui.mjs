// Shared Nuxt UI options for the Vite plugin in both apps.
// Plain ESM so vite.config.ts can import it before any build.
export const nuxtUiOptions = {
  autoImport: false,
  components: false,
  ui: { colors: { primary: "green", neutral: "slate" } },
  icon: { clientBundle: { scan: true } },
};

const COLORS_PLUGIN = "/@nuxt/ui/dist/runtime/plugins/colors.js";
const COLOR_MODE_PLUGIN = "/@nuxt/ui/dist/runtime/vue/plugins/color-mode.js";

// Nuxt UI's colors plugin adds an inline <style> element at runtime, and its colour-mode plugin
// uses useDark(), which also adds one to disable transitions. The apps' CSP (`style-src 'self'`)
// blocks inline styles. The palette lives in src/styles.css instead, and the colour mode still
// follows the device without the transition style.
export function nuxtUiCspPlugin() {
  return {
    name: "chatbot-ai:nuxt-ui-csp",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0].replace(/\\/g, "/");
      if (path.endsWith(COLORS_PLUGIN)) return "export default { install() {} };";
      if (path.endsWith(COLOR_MODE_PLUGIN)) {
        const patched = code.replaceAll("useDark()", "useDark({ disableTransition: false })");
        if (patched === code) {
          throw new Error(
            `chatbot-ai:nuxt-ui-csp: useDark() not found in ${COLOR_MODE_PLUGIN}; check the @nuxt/ui version`,
          );
        }
        return patched;
      }
    },
  };
}
