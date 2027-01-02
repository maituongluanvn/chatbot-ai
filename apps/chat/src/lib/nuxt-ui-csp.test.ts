import { nuxtUiCspPlugin } from "@chatbot-ai/ui/vite";
import { describe, expect, it } from "vitest";

const COLOR_MODE = "/node_modules/@nuxt/ui/dist/runtime/vue/plugins/color-mode.js";
const COLORS = "/node_modules/@nuxt/ui/dist/runtime/plugins/colors.js";

describe("nuxtUiCspPlugin", () => {
  const plugin = nuxtUiCspPlugin();

  it("replaces the runtime colors plugin with an empty one", () => {
    expect(plugin.transform("export default { install() { addStyle(); } };", COLORS)).toBe(
      "export default { install() {} };",
    );
  });

  it("disables the transition style in the color-mode plugin", () => {
    const code =
      'import { useDark } from "@vueuse/core";\nexport default { install() { useDark(); } };';
    expect(plugin.transform(code, COLOR_MODE)).toBe(
      'import { useDark } from "@vueuse/core";\nexport default { install() { useDark({ disableTransition: false }); } };',
    );
  });

  it("patches every useDark() call", () => {
    const code = "// useDark()\nuseDark();";
    expect(plugin.transform(code, COLOR_MODE)).toBe(
      "// useDark({ disableTransition: false })\nuseDark({ disableTransition: false });",
    );
  });

  it("throws when the useDark() target is missing", () => {
    expect(() => plugin.transform("export default { install() {} };", COLOR_MODE)).toThrow(
      /useDark\(\) not found/,
    );
  });

  it("leaves other modules alone", () => {
    expect(plugin.transform("const a = 1;", "/src/main.ts")).toBeUndefined();
  });
});
