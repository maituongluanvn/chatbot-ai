import type { ModelOption, UserUsage } from "@chatbot-ai/shared";
import { describe, expect, it } from "vitest";
import { chatLimit, nextUtcMidnight } from "./model-limit";

const sums = { messages: 0, tokens: 0, costUsd: 0 };

const usageOf = (usage: Partial<UserUsage> = {}): UserUsage => ({
  today: { ...sums, day: "2027-01-02" },
  month: { ...sums, month: "2027-01" },
  limits: { dailyMessages: 50, dailyTokens: 100_000, guestMessages: 5 },
  guestMessagesUsed: 0,
  days: [],
  months: [],
  models: [],
  modelsToday: [],
  ...usage,
});

const model = (id: string, isDefault = false): ModelOption => ({
  id,
  label: id.toUpperCase(),
  description: "",
  isDefault,
  supportsImages: false,
});

const models = [model("fast", true), model("big")];

describe("chatLimit", () => {
  it("shows the chat's own model when that model has a limit", () => {
    const usage = usageOf({
      today: { ...sums, messages: 7, day: "2027-01-02" },
      modelsToday: [
        { id: "fast", label: "FAST", messages: 3, limit: 25 },
        { id: "big", label: "BIG", messages: 4, limit: 10 },
      ],
    });
    expect(
      chatLimit(usage, { modelId: "big", agentModelId: null, models, isGuest: false }),
    ).toEqual({ kind: "model", modelLabel: "BIG", used: 4, max: 10, atLimit: false });
  });

  it("follows the agent's model when the chat has picked none", () => {
    const usage = usageOf({
      modelsToday: [
        { id: "fast", label: "FAST", messages: 3, limit: 25 },
        { id: "big", label: "BIG", messages: 9, limit: 10 },
      ],
    });
    expect(
      chatLimit(usage, { modelId: null, agentModelId: "big", models, isGuest: false }),
    ).toEqual({ kind: "model", modelLabel: "BIG", used: 9, max: 10, atLimit: false });
  });

  it("falls back to the default model when neither the chat nor an agent picked one", () => {
    const usage = usageOf({
      modelsToday: [{ id: "fast", label: "FAST", messages: 2, limit: 25 }],
    });
    expect(chatLimit(usage, { modelId: null, agentModelId: null, models, isGuest: false })).toEqual(
      { kind: "model", modelLabel: "FAST", used: 2, max: 25, atLimit: false },
    );
  });

  it("shows the day's messages when the chat's model has no limit of its own", () => {
    const usage = usageOf({
      today: { ...sums, messages: 7, day: "2027-01-02" },
      modelsToday: [{ id: "big", label: "BIG", messages: 4, limit: null }],
    });
    expect(
      chatLimit(usage, { modelId: "big", agentModelId: null, models, isGuest: false }),
    ).toEqual({ kind: "daily", modelLabel: null, used: 7, max: 50, atLimit: false });
  });

  it("shows the day's messages when the picked model is not in the usage", () => {
    const usage = usageOf({ today: { ...sums, messages: 7, day: "2027-01-02" } });
    expect(
      chatLimit(usage, { modelId: "gone", agentModelId: null, models, isGuest: false }),
    ).toEqual({ kind: "daily", modelLabel: null, used: 7, max: 50, atLimit: false });
  });

  it("shows a guest's whole allowance, never a model's or the day's", () => {
    const usage = usageOf({
      guestMessagesUsed: 4,
      today: { ...sums, messages: 4, day: "2027-01-02" },
      modelsToday: [{ id: "fast", label: "FAST", messages: 4, limit: 25 }],
    });
    expect(
      chatLimit(usage, { modelId: "fast", agentModelId: null, models, isGuest: true }),
    ).toEqual({ kind: "guest", modelLabel: null, used: 4, max: 5, atLimit: false });
  });

  it("marks the limit as reached at and above the maximum", () => {
    const at = usageOf({ modelsToday: [{ id: "fast", label: "FAST", messages: 25, limit: 25 }] });
    expect(
      chatLimit(at, { modelId: "fast", agentModelId: null, models, isGuest: false }).atLimit,
    ).toBe(true);
    const over = usageOf({ modelsToday: [{ id: "fast", label: "FAST", messages: 26, limit: 25 }] });
    expect(
      chatLimit(over, { modelId: "fast", agentModelId: null, models, isGuest: false }).atLimit,
    ).toBe(true);
  });

  it("treats a limit of zero as reached, so the bar never invites a message", () => {
    const usage = usageOf({ modelsToday: [{ id: "fast", label: "FAST", messages: 0, limit: 0 }] });
    expect(
      chatLimit(usage, { modelId: "fast", agentModelId: null, models, isGuest: false }),
    ).toEqual({ kind: "model", modelLabel: "FAST", used: 0, max: 0, atLimit: true });
  });
});

describe("nextUtcMidnight", () => {
  it("is the start of the next UTC day, whatever the time zone of the browser", () => {
    expect(nextUtcMidnight(new Date("2027-01-02T23:59:00Z"))).toBe(
      Date.parse("2027-01-03T00:00:00Z"),
    );
    expect(nextUtcMidnight(new Date("2027-01-02T00:00:00Z"))).toBe(
      Date.parse("2027-01-03T00:00:00Z"),
    );
  });

  it("rolls over a month and a year", () => {
    expect(nextUtcMidnight(new Date("2026-12-31T12:00:00Z"))).toBe(
      Date.parse("2027-01-01T00:00:00Z"),
    );
  });
});
