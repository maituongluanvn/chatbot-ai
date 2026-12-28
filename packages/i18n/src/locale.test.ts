import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLocale, STORAGE_KEY } from "./locale";

const browser = (...languages: string[]) =>
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("detectLocale", () => {
  it("takes the saved choice before the browser's language", () => {
    browser("en-US");
    localStorage.setItem(STORAGE_KEY, "vi");
    expect(detectLocale()).toBe("vi");
  });

  it("ignores a saved value that is not a language", () => {
    browser("vi-VN");
    localStorage.setItem(STORAGE_KEY, "xx");
    expect(detectLocale()).toBe("vi");
  });

  it.each([
    [["vi-VN"], "vi"],
    [["en-AU"], "en"],
    [["fr", "vi"], "vi"],
    [["fr"], "en"],
    [[], "en"],
  ])("reads %j as %s", (languages, locale) => {
    browser(...languages);
    expect(detectLocale()).toBe(locale);
  });

  it("still works when the storage throws", () => {
    browser("vi");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(detectLocale()).toBe("vi");
  });
});
