import { afterEach, describe, expect, it, vi } from "vitest";
import { detectTheme, setTheme, THEME_STORAGE_KEY } from "./theme";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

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

  it("still applies the choice when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    setTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
