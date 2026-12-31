import { describe, expect, it } from "vitest";
import { pathOnThisSite } from "./return-to";

const ORIGIN = "https://chat.example";

describe("where a sign-in goes back to", () => {
  it.each(["/", "/c/abc", "/projects/1?tab=files#top"])("keeps the path %j", (next) => {
    expect(pathOnThisSite(next, ORIGIN)).toBe(next);
  });

  // Browsers drop tabs and line breaks from an address, so "/\t/host" is "//host".
  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r\\evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "c/abc",
    undefined,
    ["/c/abc"],
  ])("goes to the start instead of %j", (next) => {
    expect(pathOnThisSite(next, ORIGIN)).toBe("/");
  });
});
