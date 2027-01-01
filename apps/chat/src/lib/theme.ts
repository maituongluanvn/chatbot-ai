import { ref } from "vue";

export const THEMES = ["system", "light", "dark"] as const;

export type Theme = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "theme";

export const isTheme = (value: unknown): value is Theme => THEMES.some((theme) => theme === value);

/** The saved choice, or the device's, when nothing valid is stored. */
export function detectTheme(): Theme {
  // Reading localStorage throws where the browser blocks storage.
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isTheme(saved)) return saved;
  } catch {}
  return "system";
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Whether the device asks for dark. Old browsers and jsdom have no matchMedia. */
function deviceIsDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DARK_QUERY).matches
  );
}

const theme = ref<Theme>("system");

/** Keeps the browser's bar in the color of the page. */
function showColor() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  const color = getComputedStyle(document.documentElement).backgroundColor;
  if (color) meta.content = color;
}

function show(next: Theme) {
  // No attribute means the device's choice, through the media query in styles.css.
  if (next === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  // Nuxt UI's theme, utilities and old light-dark() tokens all follow the dark class.
  const dark = next === "dark" || (next === "system" && deviceIsDark());
  document.documentElement.classList.toggle("dark", dark);
  showColor();
}

/** Changes the theme at once and remembers it. Throws nothing if storage is blocked. */
export function setTheme(next: Theme) {
  theme.value = next;
  show(next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {}
}

export function useTheme() {
  return { theme };
}

/** Applies the saved theme and follows the device and the app's other tabs. */
export function startTheme() {
  const initial = detectTheme();
  theme.value = initial;
  show(initial);
  // While System is chosen, follow the device; the bar color follows either way.
  window.matchMedia(DARK_QUERY).addEventListener("change", () => {
    if (theme.value === "system") show("system");
    else showColor();
  });
  // In case the styles were not ready when the app started.
  window.addEventListener("load", showColor, { once: true });
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key !== THEME_STORAGE_KEY) return;
    const next = isTheme(newValue) ? newValue : "system";
    theme.value = next;
    show(next);
  });
}
