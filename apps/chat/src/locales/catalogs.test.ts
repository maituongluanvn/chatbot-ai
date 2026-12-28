import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "./en";
import { vi } from "./vi";

const flatten = (node: object, prefix = ""): [string, string][] =>
  Object.entries(node).flatMap(([name, value]) =>
    typeof value === "string"
      ? [[`${prefix}${name}`, value] as [string, string]]
      : flatten(value as object, `${prefix}${name}.`),
  );

const english = new Map(flatten(en));
const vietnamese = new Map(flatten(vi));

const namedValues = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort();

/** The source of every screen, of the app and of the shared components. */
const sources = ["src", "../../packages/ui/src"].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(vue|ts)$/.test(file) && !/test\.ts$|locales/.test(file))
    .map((file) => readFileSync(`${root}/${file}`, "utf8")),
);

describe("catalogs", () => {
  it("have the same keys, the same named values and no empty text", () => {
    expect([...vietnamese.keys()]).toEqual([...english.keys()]);
    for (const [key, text] of english) {
      expect(text.trim(), key).not.toBe("");
      expect(vietnamese.get(key)?.trim(), key).not.toBe("");
      expect(namedValues(vietnamese.get(key) ?? ""), key).toEqual(namedValues(text));
    }
  });

  it("have every key that the code asks for", () => {
    const areas = Object.keys(en).join("|");
    const asked = sources.flatMap((source) =>
      [...source.matchAll(new RegExp(`["'](?:(?:${areas})\\.\\w+|title)["'](?!\\s*:)`, "g"))]
        .map(([match]) => match.slice(1, -1))
        .filter((key) => key !== "title"),
    );
    expect(asked.length).toBeGreaterThan(100);
    expect(asked.filter((key) => !english.has(key))).toEqual([]);
  });
});
