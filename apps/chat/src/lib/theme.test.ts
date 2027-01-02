import { afterEach, describe, expect, it, vi } from "vitest";
import { detectTheme, setTheme, startTheme, THEME_STORAGE_KEY } from "./theme";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.classList.remove("dark");
});

/** Lets the test decide what the device prefers and fire changes to it. */
function stubDevice(dark: boolean) {
  const listeners: Array<() => void> = [];
  const media = {
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };
  const matchMedia = vi.fn((_query: string) => media);
  vi.stubGlobal("matchMedia", matchMedia);
  const change = (next: boolean) => {
    media.matches = next;
    for (const listener of listeners) listener();
  };
  return { matchMedia, change };
}

describe("detectTheme", () => {
  it("follows the device when nothing is saved", () => {
    expect(detectTheme()).toBe("system");
  });

  it("takes a saved choice", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(detectTheme()).toBe("dark");
  });

  it("ignores a saved value that is not a theme", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "blue");
    expect(detectTheme()).toBe("system");
  });

  it("still works when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(detectTheme()).toBe("system");
  });
});

describe("setTheme", () => {
  it("sets the attribute, remembers the choice and clears it for the device", () => {
    setTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    setTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    setTheme("system");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });

  it("toggles the dark class with the choice", () => {
    setTheme("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    setTheme("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("follows the device while the choice is system", () => {
    const { matchMedia, change } = stubDevice(true);
    setTheme("system");
    expect(matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: dark)");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    change(false);
    setTheme("system");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("follows the device when it changes while the choice is system", () => {
    const { change } = stubDevice(false);
    localStorage.setItem(THEME_STORAGE_KEY, "system");
    startTheme();
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    change(true);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    change(false);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("still applies the choice when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    setTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
