import { schema } from "@chatbot-ai/db/schema";
import type { UserUsage } from "@chatbot-ai/shared/schemas";
import { UserUsageSchema } from "@chatbot-ai/shared/schemas";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetModels } from "./test-admin";
import { createConversation, env, fetchWorker, openTab, request, signIn } from "./test-chat";
import { dayOf } from "./usage";
import { getUserUsage } from "./user-usage";

const db = drizzle(env.DB, { schema });
const DAY_MS = 24 * 60 * 60 * 1000;

const add = (day: string, userId: string, modelId: string, messages: number, micros: number) =>
  env.DB.prepare("INSERT INTO usage_daily VALUES (?, ?, ?, ?, 0, ?, ?)")
    .bind(day, userId, modelId, messages, messages * 100, micros)
    .run();

const usageOf = async (userId: string, query = "") => {
  const response = await request(`/api/usage${query}`, userId);
  expect(response.status).toBe(200);
  return UserUsageSchema.parse(await response.json());
};

beforeEach(async () => {
  await resetModels();
  await env.DB.prepare("DELETE FROM usage_daily").run();
});

describe("GET /api/usage", () => {
  it("needs a session", async () => {
    expect((await fetchWorker("/api/usage")).status).toBe(401);
    expect((await fetchWorker("/api/usage?userId=uma")).status).toBe(401);
  });

  it("shows only the caller's own numbers, whatever user ID the request names", async () => {
    const today = dayOf(Date.now());
    await add(today, "uma", "gpt-oss-120b", 3, 3_000);
    await add(today, "vic", "gpt-oss-120b", 50, 900_000);

    for (const query of ["", "?userId=vic", "?user_id=vic&userId=vic"]) {
      const usage = await usageOf("uma", query);
      expect(usage.today).toEqual({ day: today, messages: 3, tokens: 300, costUsd: 0.003 });
      expect(usage.models.map(({ messages }) => messages)).toEqual([3]);
    }
    const vic = await usageOf("vic");
    expect(vic.today.messages).toBe(50);
  });

  it("is empty for a new user, with every day and month and the default limits", async () => {
    const usage = await usageOf("newbie");
    expect(usage.today.messages).toBe(0);
    expect(usage.month).toEqual({
      month: dayOf(Date.now()).slice(0, 7),
      messages: 0,
      tokens: 0,
      costUsd: 0,
    });
    expect(usage.days).toHaveLength(30);
    expect(usage.days.at(-1)?.day).toBe(dayOf(Date.now()));
    expect(usage.months).toHaveLength(12);
    expect(usage.months.at(-1)?.month).toBe(dayOf(Date.now()).slice(0, 7));
    expect(usage.models).toEqual([]);
    expect(usage.modelsToday.map(({ id, messages, limit }) => [id, messages, limit])).toEqual([
      ["gpt-oss-120b", 0, null],
      ["qwen3.8-27b", 0, null],
    ]);
    expect(usage.limits).toEqual({
      dailyMessages: 100,
      dailyTokens: 500_000,
      guestMessages: 20,
    });
    expect(usage.guestMessagesUsed).toBe(0);
  });

  it("uses the user's own limits when an admin set them", async () => {
    await usageOf("limited");
    await env.DB.prepare("INSERT INTO user_quotas VALUES ('limited', 7, NULL)").run();
    expect((await usageOf("limited")).limits).toEqual({
      dailyMessages: 7,
      dailyTokens: 500_000,
      guestMessages: 20,
    });
  });

  it("shows today's messages for each enabled model, and none for disabled ones", async () => {
    const today = dayOf(Date.now());
    const yesterday = dayOf(Date.now() - DAY_MS);
    await add(today, "models-today", "gpt-oss-120b", 2, 2_000);
    await add(today, "models-today", "qwen3.8-27b", 1, 5_000);
    await add(yesterday, "models-today", "gpt-oss-120b", 4, 4_000);
    await add(today, "models-today", "gemma-4-26b-a4b-it", 9, 9_000);
    await add(today, "someone-else", "gpt-oss-120b", 9, 9_000);

    await env.DB.prepare("UPDATE models SET daily_messages = 4 WHERE id = 'gpt-oss-120b'").run();
    const usage = await usageOf("models-today");
    expect(usage.modelsToday).toEqual([
      { id: "gpt-oss-120b", label: "GPT-OSS 120B", messages: 2, limit: 4 },
      { id: "qwen3.8-27b", label: "Qwen 3.8 27B", messages: 1, limit: null },
    ]);
    expect(usage.today.messages).toBe(12);
  });

  it("counts every message of a guest against the guest limit, and only their own", async () => {
    await signIn("guest-usage");
    await env.DB.prepare("UPDATE user SET is_anonymous = 1 WHERE id = 'guest-usage'").run();
    const today = dayOf(Date.now());
    const day = (back: number) => dayOf(Date.now() - back * DAY_MS);
    await add(today, "guest-usage", "gpt-oss-120b", 2, 2_000);
    await add(day(40), "guest-usage", "gpt-oss-120b", 3, 3_000);
    await add(today, "account-usage", "gpt-oss-120b", 9, 9_000);

    const guest = await usageOf("guest-usage");
    expect(guest.guestMessagesUsed).toBe(5);
    expect(guest.limits.guestMessages).toBe(20);
    const account = await usageOf("account-usage");
    expect(account.guestMessagesUsed).toBe(0);
  });
});

describe("getUserUsage", () => {
  // 15 March 2026, so the months and the 30 days cross into February.
  const now = Date.UTC(2026, 2, 15, 12);
  const day = (back: number) => dayOf(now - back * DAY_MS);

  it("adds up days, months and the models of this month", async () => {
    await add(day(0), "ida", "gpt-oss-120b", 2, 2_000);
    await add(day(0), "ida", "gemma-4-26b-a4b-it", 1, 5_000);
    await add(day(10), "ida", "gpt-oss-120b", 4, 4_000);
    // Last month: in the days and the months, not in the models of this month.
    await add(day(20), "ida", "gpt-oss-120b", 8, 8_000);
    // A year ago: in neither.
    await add(day(400), "ida", "gpt-oss-120b", 100, 100_000);
    await add(day(0), "jon", "gpt-oss-120b", 9, 9_000);

    const usage: UserUsage = await getUserUsage(env, db, "ida", now);

    expect(usage.today).toEqual({ day: "2026-03-15", messages: 3, tokens: 300, costUsd: 0.007 });
    expect(usage.month).toEqual({ month: "2026-03", messages: 7, tokens: 700, costUsd: 0.011 });
    expect(usage.days[0].day).toBe(day(29));
    expect(usage.days.reduce((sum, { messages }) => sum + messages, 0)).toBe(15);
    expect(usage.months.map(({ month }) => month)).toEqual([
      "2025-04",
      "2025-05",
      "2025-06",
      "2025-07",
      "2025-08",
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
    expect(usage.months.find(({ month }) => month === "2026-02")?.messages).toBe(8);
    expect(usage.months.reduce((sum, { messages }) => sum + messages, 0)).toBe(15);
    // The most expensive first, with the model's name when it is known.
    expect(usage.models.map(({ id, messages }) => [id, messages])).toEqual([
      ["gpt-oss-120b", 6],
      ["gemma-4-26b-a4b-it", 1],
    ]);
    expect(usage.models[0].label).not.toBe(usage.models[0].id);
  });
});

describe("a chat", () => {
  it("shows up in the usage of its user, with its title, and not in anyone else's", async () => {
    const id = await createConversation("chatter");
    const tab = await openTab(id, "chatter");
    tab.send("r1", "Hello");
    await tab.waitForEnd("r1");
    tab.close();

    await vi.waitFor(async () => {
      const usage = await usageOf("chatter");
      expect(usage.today.messages).toBe(1);
      // The answer and the title.
      expect(usage.models.reduce((sum, { tokens }) => sum + tokens, 0)).toBe(usage.today.tokens);
      expect(usage.today.tokens).toBeGreaterThan(0);
    });
    expect((await usageOf("bystander")).today.messages).toBe(0);
  });
});
