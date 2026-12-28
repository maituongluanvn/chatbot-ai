import { CreateAgentSchema } from "@chatbot-ai/shared";
import { describe, expect, it } from "vitest";
import { en } from "../locales/en";
import { vi } from "../locales/vi";
import { AGENT_TEMPLATES, fromTemplate } from "./agent-templates";

const lookup = (catalog: object) => (key: string) => {
  const text = key.split(".").reduce<unknown>((node, part) => (node as never)?.[part], catalog);
  if (typeof text !== "string") throw new Error(`No text for ${key}`);
  return text;
};

describe("agent templates", () => {
  it("are four, with an ID of their own", () => {
    expect(AGENT_TEMPLATES.map(({ id }) => id)).toEqual([
      "developer",
      "marketing",
      "teacher",
      "support",
    ]);
  });

  it.each([
    ["en", en],
    ["vi", vi],
  ])("make an agent that the server accepts, in %s", (_, catalog) => {
    for (const template of AGENT_TEMPLATES) {
      const agent = fromTemplate(template, lookup(catalog));
      expect(CreateAgentSchema.parse(agent)).toEqual(agent);
      expect(agent.instructions.length).toBeGreaterThan(100);
      expect(agent.starters.length).toBeGreaterThan(0);
      // vue-i18n reads these characters as its own syntax.
      expect(Object.values(agent).join(" ")).not.toMatch(/[{}@|]/);
    }
  });
});
