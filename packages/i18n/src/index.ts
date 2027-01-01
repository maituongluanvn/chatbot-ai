import { computed } from "vue";
import { createI18n, useI18n } from "vue-i18n";
import { DEFAULT_LOCALE, detectLocale, isLocale, type Locale, STORAGE_KEY } from "./locale";
import { en as uiEn } from "./locales/en";

export { useI18n } from "vue-i18n";
export * from "./locale";
export { en as uiEn, type UiMessages } from "./locales/en";

/** A sentence to translate when it is shown, or one that is ready, as from the server. */
export type Text = { key: string; params?: Record<string, unknown> } | { raw: string };

/** Carries a sentence out of code that runs outside a component. */
export class LocalError extends Error {
  constructor(readonly text: Text) {
    super("raw" in text ? text.raw : text.key);
  }
}

type Messages = Record<string, unknown>;
type Loaders = Record<Locale, () => Promise<Messages>>;

// A catalog is typed where it is written, so the instance only needs to know the shared part.
export const i18n = createI18n<[typeof uiEn], Locale, false>({
  legacy: false,
  locale: DEFAULT_LOCALE,
  fallbackLocale: DEFAULT_LOCALE,
  messages: { en: uiEn, vi: uiEn },
  // Vietnamese has one plural form, and English two.
  pluralRules: { vi: () => 0 },
});

let loaders: Loaders | undefined;
let titleKey: string | undefined;
const loaded = new Set<Locale>();

async function load(locale: Locale) {
  if (loaded.has(locale) || !loaders) return;
  // Every catalog holds the shared texts and more.
  i18n.global.setLocaleMessage(locale, (await loaders[locale]()) as typeof uiEn);
  loaded.add(locale);
}

function show(locale: Locale) {
  i18n.global.locale.value = locale;
  document.documentElement.lang = locale;
  if (titleKey) document.title = i18n.global.t(titleKey);
}

/** Changes the language and remembers it. Throws, and changes nothing, if it does not load. */
export async function setLocale(locale: Locale) {
  await load(locale);
  show(locale);
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {}
}

/** Loads the language before the app is mounted, so that the wrong one never flashes. */
export async function startI18n(catalogs: Loaders, title: string) {
  loaders = catalogs;
  titleKey = title;
  loaded.clear();
  const locale = detectLocale();
  try {
    await load(locale);
    show(locale);
  } catch {
    await load(DEFAULT_LOCALE);
    show(DEFAULT_LOCALE);
  }
  // Other tabs of this app follow.
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key === STORAGE_KEY && isLocale(newValue)) {
      load(newValue).then(
        () => show(newValue),
        () => {},
      );
    }
  });
  return i18n;
}

/** Turns a Text into a sentence, in the language of the moment. */
export function useText() {
  const { t } = useI18n({ useScope: "global" });
  return (text: Text): string => {
    if ("raw" in text) return text.raw;
    const { count } = text.params ?? {};
    const options = typeof count === "number" ? { plural: count } : {};
    return t(text.key, text.params ?? {}, options);
  };
}

/** Dates and numbers in the chosen language. */
export function useFormat() {
  const { locale } = useI18n({ useScope: "global" });
  const megabytes = computed(
    () =>
      new Intl.NumberFormat(locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  );
  return {
    fileSize: (size: number): string =>
      size < 1024 * 1024
        ? `${Math.max(1, Math.round(size / 1024))} KB`
        : `${megabytes.value.format(size / 1024 / 1024)} MB`,
    percent: (part: number): string =>
      new Intl.NumberFormat(locale.value, { style: "percent" }).format(part),
    number: (value: number): string => new Intl.NumberFormat(locale.value).format(value),
    /** In dollars, with cents, and more digits for amounts below one cent. */
    usd: (value: number): string =>
      new Intl.NumberFormat(locale.value, {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: value > 0 && value < 0.01 ? 4 : 2,
      }).format(value),
    /** A day such as 2026-12-28, which is in UTC. */
    day: (day: string): string =>
      new Intl.DateTimeFormat(locale.value, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${day}T00:00:00Z`)),
    /** A time of day, in the browser's time zone. */
    time: (ms: number): string =>
      new Intl.DateTimeFormat(locale.value, { hour: "numeric", minute: "2-digit" }).format(ms),
    /** A month such as 2026-12, which is in UTC. */
    month: (month: string): string =>
      new Intl.DateTimeFormat(locale.value, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${month}-01T00:00:00Z`)),
  };
}
