/** A third language needs a catalog for each place that has one, and a line here. */
export const LOCALES = [
  { code: "vi", name: "Tiếng Việt" },
  { code: "en", name: "English" },
] as const;

export type Locale = (typeof LOCALES)[number]["code"];

export const DEFAULT_LOCALE: Locale = "en";
export const STORAGE_KEY = "locale";

export const isLocale = (value: unknown): value is Locale =>
  LOCALES.some(({ code }) => code === value);

/** The saved choice, or the browser's first language that there is a catalog for. */
export function detectLocale(): Locale {
  // Reading localStorage throws where the browser blocks storage.
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {}
  for (const language of navigator.languages ?? []) {
    const code = language.split("-")[0]?.toLowerCase();
    if (isLocale(code)) return code;
  }
  return DEFAULT_LOCALE;
}
