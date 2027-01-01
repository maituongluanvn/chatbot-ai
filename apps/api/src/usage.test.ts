import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { schema } from "@chatbot-ai/db/schema";
import type { UsageLimits } from "@chatbot-ai/shared/admin";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMockModel } from "./models";
import { callAdmin, resetModels } from "./test-admin";
import { createConversation, env, openTab, request, savedMessages, withAgent } from "./test-chat";
import {
  cleanUsage,
  dayOf,
  RESERVATION_MS,
  releaseUsage,
  reserveUsage,
  settleUsage,
  usageLimits,
} from "./usage";

const db = drizzle(env.DB, { schema });
const events = () => db.select().from(schema.usageEvents).orderBy(schema.usageEvents.requestId);
const daily = () => db.select().from(schema.usageDaily);

const LIMITS: UsageLimits = {
  userDailyMessages: 1000,
  userDailyTokens: 1_000_000,
  siteDailyCostUsd: 100,
  guestMessages: 20,
};
const TOKENS = { input: 100, output: 50 };

const reserve = (
  conversationId: string,
  requestId: string,
  limits: Partial<UsageLimits> = {},
  now?: number,
) =>
  reserveUsage(
    env,
    { requestId, conversationId, modelId: "gpt-oss-120b", tokens: TOKENS, costMicros: 1000 },
    { ...LIMITS, ...limits },
    now,
  );

const settle = (requestId: string, status: "completed" | "error" = "completed") =>
  settleUsage(env, {
    requestId,
    modelId: "gpt-oss-120b",
    status,
    isFallback: false,
    tokens: { input: 10, output: 20 },
    costMicros: 7,
    latencyMs: 5,
  });

const count = (results: string[], result: string) => results.filter((r) => r === result).length;

beforeEach(resetModels);

describe("reserving usage", () => {
  it("lets ten parallel requests take only what is left of each limit", async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => createConversation()));
    const cases: [Partial<UsageLimits>, string][] = [
      [{ userDailyMessages: 3 }, "user-limit"],
      [{ userDailyTokens: 3 * 150 + 149 }, "user-limit"],
      [{ siteDailyCostUsd: 0.0039 }, "site-limit"],
    ];
    for (const [limits, refusal] of cases) {
      await env.DB.prepare("DELETE FROM usage_events").run();
      const results = await Promise.all(ids.map((id) => reserve(id, `${id}:r`, limits)));
      expect(count(results, "reserved"), refusal).toBe(3);
      expect(count(results, refusal)).toBe(7);
    }
  });

  it("counts finished answers and running ones together", async () => {
    const id = await createConversation();
    expect(await reserve(id, "a", { userDailyMessages: 2 })).toBe("reserved");
    await settle("a");
    expect(await reserve(id, "b", { userDailyMessages: 2 })).toBe("reserved");
    expect(await reserve(id, "c", { userDailyMessages: 2 })).toBe("user-limit");
  });

  it("keeps the limit of one user apart from another's, but the site's cost together", async () => {
    const [alice, bob] = [await createConversation("alice"), await createConversation("bob")];
    expect(await reserve(alice, "a", { userDailyMessages: 1 })).toBe("reserved");
    expect(await reserve(alice, "b", { userDailyMessages: 1 })).toBe("user-limit");
    expect(await reserve(bob, "c", { userDailyMessages: 1 })).toBe("reserved");
    expect(await reserve(bob, "d", { siteDailyCostUsd: 0.002 })).toBe("site-limit");
  });

  it("uses a user's own limit in place of the setting", async () => {
    const [alice, bob] = [await createConversation("alice"), await createConversation("bob")];
    await env.DB.prepare("INSERT INTO user_quotas VALUES ('alice', 0, NULL)").run();
    expect(await reserve(alice, "a")).toBe("user-limit");
    expect(await reserve(bob, "b")).toBe("reserved");
  });

  it("reserves once for a repeated request", async () => {
    const id = await createConversation();
    expect(await reserve(id, "a")).toBe("reserved");
    expect(await reserve(id, "a")).toBe("known");
    expect(await events()).toHaveLength(1);
  });

  it("frees a reservation that was released, or that no turn came back for", async () => {
    const id = await createConversation();
    const now = Date.UTC(2026, 0, 1, 12);
    const one = { userDailyMessages: 1 };
    await reserve(id, "a", one, now);
    await releaseUsage(env, "a");
    expect(await reserve(id, "b", one, now)).toBe("reserved");
    expect(await reserve(id, "c", one, now + RESERVATION_MS - 1)).toBe("user-limit");
    expect(await reserve(id, "d", one, now + RESERVATION_MS)).toBe("reserved");
  });

  it("starts again on the next day", async () => {
    const id = await createConversation();
    const late = Date.UTC(2026, 0, 1, 23, 59);
    await reserve(id, "a", { userDailyMessages: 1 }, late);
    expect(await reserve(id, "b", { userDailyMessages: 1 }, late + 60_000)).toBe("reserved");
  });

  it("keeps ten parallel requests of a model to its daily limit, apart from other models and users", async () => {
    await env.DB.prepare("UPDATE models SET daily_messages = 3 WHERE id = 'gpt-oss-120b'").run();
    const ids = await Promise.all(Array.from({ length: 10 }, () => createConversation()));
    const results = await Promise.all(ids.map((id) => reserve(id, `${id}:r`)));
    expect(count(results, "reserved")).toBe(3);
    expect(count(results, "model-limit")).toBe(7);

    const bob = await createConversation("bob");
    expect(await reserve(bob, "bob:r")).toBe("reserved");
    const other = await createConversation("carol");
    const qwen = await reserveUsage(
      env,
      {
        requestId: "qwen:r",
        conversationId: other,
        modelId: "qwen3.8-27b",
        tokens: TOKENS,
        costMicros: 1000,
      },
      LIMITS,
    );
    expect(qwen).toBe("reserved");
  });
});

describe("recording usage", () => {
  it("counts a repeated write once", async () => {
    const id = await createConversation();
    await reserve(id, "a");
    expect(await settle("a")).toBe(true);
    expect(await settle("a")).toBe(false);
    await Promise.all([settle("a"), settle("a")]);
    expect(await daily()).toEqual([
      {
        day: dayOf(Date.now()),
        userId: "alice",
        modelId: "gpt-oss-120b",
        messages: 1,
        failures: 0,
        tokens: 30,
        costMicros: 7,
      },
    ]);
  });

  it("counts an answer that came after its reservation expired, and drops old events", async () => {
    const id = await createConversation();
    await reserve(id, "late");
    expect(await cleanUsage(env, Date.now() + RESERVATION_MS)).toEqual({ expired: 1 });
    expect((await events())[0].status).toBe("expired");
    expect(await settle("late")).toBe(true);
    await cleanUsage(env, Date.now() + 91 * 24 * 60 * 60 * 1000);
    expect(await events()).toEqual([]);
    expect(await daily()).toHaveLength(1);
  });

  it("counts a failure, but not as a message", async () => {
    const id = await createConversation();
    await reserve(id, "a");
    await settle("a", "error");
    expect(await daily()).toMatchObject([{ messages: 0, failures: 1 }]);
  });
});

describe("the limits in a chat", () => {
  let id: string;
  const createModel = vi.fn((_env: unknown, model: { providerModelId: string }) =>
    getMockModel(model.providerModelId),
  );
  const logger = { info: vi.fn(), error: vi.fn() };

  const prepare = (conversationId: string, create: unknown = createModel) =>
    withAgent(conversationId, (agent) => {
      agent.createModel = create as typeof agent.createModel;
      agent.logger = logger;
    });
  const chatEvent = async () => (await events()).find(({ kind }) => kind === "chat");

  const failWith = (statusCode: number) => () =>
    new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: "echo",
          url: "https://gateway.example",
          requestBodyValues: {},
          statusCode,
          isRetryable: false,
        });
      },
    });

  beforeEach(async () => {
    vi.clearAllMocks();
    id = await createConversation();
    await prepare(id);
  });

  it("records the model, tokens, cost and time of an answer, and the cost of its title", async () => {
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    await tab.waitForEnd("r1");
    await vi.waitFor(async () => expect(await events()).toHaveLength(2));
    expect(await events()).toMatchObject([
      {
        requestId: `${id}:r1`,
        kind: "chat",
        userId: "alice",
        modelId: "gpt-oss-120b",
        status: "completed",
        isFallback: false,
        inputTokens: 10,
        outputTokens: 20,
        costMicros: Math.ceil(10 * 0.35 + 20 * 0.75),
        latencyMs: expect.any(Number),
      },
      { requestId: `${id}:r1:title`, kind: "title", status: "completed" },
    ]);
    expect(await daily()).toMatchObject([{ messages: 1, tokens: 60 }]);
  });

  it("never calls the model for a user over the limit, and saves nothing", async () => {
    await callAdmin("/settings", "PATCH", { userDailyMessages: 0 });
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    const end = await tab.waitForEnd("r1");
    expect(end.error).toBe(true);
    expect(end.body).toContain("your limit for today");
    expect(createModel).not.toHaveBeenCalled();
    expect(await savedMessages(id)).toEqual([]);

    const other = await createConversation("bob");
    await callAdmin("/users/bob", "PATCH", { dailyMessages: 5, dailyTokens: null });
    const bob = await openTab(other, "bob");
    bob.send("r1", "Hello");
    expect((await bob.waitForEnd("r1")).error).not.toBe(true);
  });

  it("names the model whose own daily limit is reached, and calls nothing", async () => {
    await callAdmin("/models/gpt-oss-120b", "PATCH", { dailyMessages: 1 });
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    await tab.waitForEnd("r1");
    tab.send("r2", "Again");
    const end = await tab.waitForEnd("r2");
    expect(end.error).toBe(true);
    expect(end.body).toContain("GPT-OSS 120B has reached its limit for today");
    expect(await savedMessages(id)).toHaveLength(2);
  });

  it("lets ten parallel chats of one user take only what is left", async () => {
    await callAdmin("/settings", "PATCH", { userDailyMessages: 3 });
    const ids = await Promise.all(Array.from({ length: 10 }, () => createConversation()));
    for (const conversationId of ids) await prepare(conversationId);
    const tabs = await Promise.all(ids.map((conversationId) => openTab(conversationId)));
    for (const tab of tabs) tab.send("r1", "Hello");
    const ends = await Promise.all(tabs.map((tab) => tab.waitForEnd("r1")));
    expect(ends.filter(({ error }) => error).length).toBe(7);
    expect((await events()).filter(({ kind }) => kind === "chat")).toHaveLength(3);
  });

  it("says that the site is at its limit", async () => {
    await callAdmin("/settings", "PATCH", { siteDailyCostUsd: 0 });
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    expect((await tab.waitForEnd("r1")).body).toContain("site has reached its limit");
    expect(createModel).not.toHaveBeenCalled();
  });

  it("writes one answer at a time in a conversation, for every tab", async () => {
    const [first, second] = [await openTab(id), await openTab(id)];
    first.send("r1", Array.from({ length: 60 }, (_, index) => `word${index}`).join(" "));
    await first.waitFor((frame) => frame.body?.includes("word2") === true);
    second.send("r2", "Me too");
    const refused = await second.waitForEnd("r2");
    expect(refused.body).toContain("Wait until the current answer is finished");
    expect((await first.waitForEnd("r1")).error).not.toBe(true);

    second.send("r3", "Now");
    expect((await second.waitForEnd("r3")).error).not.toBe(true);
    expect(await savedMessages(id)).toHaveLength(4);
  });

  it("records a stopped answer with an estimate", async () => {
    await prepare(
      id,
      () =>
        new MockLanguageModelV4({
          doStream: async ({ abortSignal }) => ({
            stream: new ReadableStream<LanguageModelV4StreamPart>({
              start(controller) {
                controller.enqueue({ type: "stream-start", warnings: [] });
                controller.enqueue({ type: "text-start", id: "0" });
                controller.enqueue({ type: "text-delta", id: "0", delta: "Partial" });
                abortSignal?.addEventListener("abort", () => controller.error(abortSignal.reason));
              },
            }),
          }),
        }),
    );
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    await tab.waitFor((frame) => frame.body?.includes("Partial") === true);
    tab.sendFrame({ type: "cf_agent_chat_request_cancel", id: "r1" });
    await tab.waitForEnd("r1");
    await vi.waitFor(async () => expect((await chatEvent())?.status).toBe("aborted"));
    const event = await chatEvent();
    expect(event?.inputTokens).toBeGreaterThan(0);
    expect(event?.outputTokens).toBeGreaterThan(0);
    expect(event?.outputTokens).toBeLessThan(20);
    expect(await daily()).toMatchObject([{ messages: 1, failures: 0 }]);
  });

  it("records an answer from the fallback with the fallback's price", async () => {
    await env.DB.prepare(
      "UPDATE models SET fallback_model_id = 'qwen3.8-27b' WHERE id = 'gpt-oss-120b'",
    ).run();
    // The provider reports which model answered.
    await prepare(
      id,
      () =>
        new MockLanguageModelV4({
          doStream: async () => ({
            stream: new ReadableStream<LanguageModelV4StreamPart>({
              start(controller) {
                controller.enqueue({ type: "stream-start", warnings: [] });
                controller.enqueue({ type: "text-start", id: "0" });
                controller.enqueue({ type: "text-delta", id: "0", delta: "Hi" });
                controller.enqueue({ type: "text-end", id: "0" });
                controller.enqueue({
                  type: "finish",
                  finishReason: { unified: "stop", raw: "stop" },
                  usage: {
                    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 20, text: 20, reasoning: 0 },
                  },
                  providerMetadata: { cloudflare: { model: "@cf/qwen/qwen3.8-27b" } },
                });
                controller.close();
              },
            }),
          }),
        }),
    );
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    await tab.waitForEnd("r1");
    await vi.waitFor(async () => expect((await chatEvent())?.status).toBe("completed"));
    expect(await chatEvent()).toMatchObject({
      modelId: "qwen3.8-27b",
      isFallback: true,
      costMicros: Math.ceil(10 * 0.45 + 20 * 3.2),
    });

    // The answer counted against the model that answered, not the one that was chosen.
    await env.DB.prepare("UPDATE models SET daily_messages = 1 WHERE id = 'qwen3.8-27b'").run();
    const next = await createConversation();
    expect(
      await reserveUsage(
        env,
        {
          requestId: "after-fallback",
          conversationId: next,
          modelId: "qwen3.8-27b",
          tokens: TOKENS,
          costMicros: 1000,
        },
        LIMITS,
      ),
    ).toBe("model-limit");
  });

  it.each([
    [429, "The model is busy"],
    [410, "This model is not available now"],
    [503, "This model is not available now"],
    [400, "The model could not answer"],
  ])(
    "explains a failure with status %i and records it",
    async (status, text) => {
      await prepare(id, failWith(status));
      const tab = await openTab(id);
      tab.send("r1", "Hello");
      await tab.waitFor((frame) => frame.body?.includes(text) === true);
      await vi.waitFor(async () => expect((await chatEvent())?.status).toBe("error"));
      expect(await chatEvent()).toMatchObject({ inputTokens: 0, costMicros: 0 });
      expect((await chatEvent())?.error).toContain(String(status));
    },
    15_000,
  );

  it("limits how fast one user sends, but not another", async () => {
    await env.DB.prepare("INSERT INTO rate_limit VALUES ('m', 'message:alice', 20, ?)")
      .bind(Date.now())
      .run();
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    expect((await tab.waitForEnd("r1")).body).toContain("too fast");
    expect(createModel).not.toHaveBeenCalled();
    const bob = await openTab(await createConversation("bob"), "bob");
    bob.send("r1", "Hello");
    expect((await bob.waitForEnd("r1")).error).not.toBe(true);
  });

  it("limits uploads", async () => {
    await env.DB.prepare("INSERT INTO rate_limit VALUES ('u', 'upload:alice', 30, ?)")
      .bind(Date.now())
      .run();
    const upload = (userId: string, conversationId: string) =>
      request(`/api/conversations/${conversationId}/files?name=a.txt`, userId, {
        method: "POST",
        body: "text",
      });
    expect((await upload("alice", id)).status).toBe(429);
    expect((await upload("bob", await createConversation("bob"))).status).toBe(201);
  });

  it("logs the ID of the request that opened the socket with each answer", async () => {
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    await tab.waitForEnd("r1");
    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith("chat.turn.ended", expect.anything()),
    );
    const fieldsOf = (event: string) =>
      logger.info.mock.calls.find(([name]) => name === event)?.[1] as Record<string, unknown>;
    const { requestId } = fieldsOf("chat.socket.opened");
    expect(requestId).toEqual(expect.any(String));
    expect(fieldsOf("chat.turn.ended").connectionRequestId).toBe(requestId);
  });
});

it("has limits before an admin sets any", () => {
  expect(usageLimits({})).toEqual({
    userDailyMessages: 100,
    userDailyTokens: 500_000,
    siteDailyCostUsd: 2,
    guestMessages: 20,
  });
});
