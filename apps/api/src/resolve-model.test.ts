import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { schema } from "@chatbot-ai/db/schema";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveModel } from "./resolve-model";
import { callAdmin, resetModels } from "./test-admin";
import { createConversation, env, openTab, request, savedMessages, withAgent } from "./test-chat";

const GPT = "mock:@cf/openai/gpt-oss-120b";
const QWEN = "mock:@cf/qwen/qwen3.8-27b";

const db = drizzle(env.DB, { schema });

const setDefault = (defaultModelId: string) => callAdmin("/settings", "PATCH", { defaultModelId });
const update = (id: string, body: unknown) => callAdmin(`/models/${id}`, "PATCH", body);

const answers = async (id: string) =>
  (await savedMessages(id))
    .filter(({ role }) => role === "assistant")
    .map(({ metadata }) => metadata);

beforeEach(resetModels);

describe("the model of the next message", () => {
  it("follows a new default in a chat that is already open", async () => {
    const id = await createConversation();
    const tab = await openTab(id);
    tab.send("r1", "One");
    await tab.waitForEnd("r1");

    await setDefault("qwen3.8-27b");
    tab.send("r2", "Two");
    await tab.waitForEnd("r2");

    await vi.waitFor(async () =>
      expect(await answers(id)).toMatchObject([{ modelId: GPT }, { modelId: QWEN }]),
    );
  });

  it("does not change an answer that is already running", async () => {
    const id = await createConversation();
    const tab = await openTab(id);
    tab.send("r1", Array.from({ length: 30 }, (_, index) => `word${index}`).join(" "));
    await tab.waitFor((frame) => frame.body?.includes("word2") === true);
    await setDefault("qwen3.8-27b");
    await tab.waitForEnd("r1");

    expect(tab.answer("r1")).toContain("word29");
    await vi.waitFor(async () => expect(await answers(id)).toMatchObject([{ modelId: GPT }]));
  });

  it("is the conversation's own, and the default with a notice once that is disabled", async () => {
    const id = await createConversation();
    await request(`/api/conversations/${id}`, "alice", {
      method: "PATCH",
      body: JSON.stringify({ modelId: "qwen3.8-27b" }),
    });
    const tab = await openTab(id);
    tab.send("r1", "One");
    await tab.waitForEnd("r1");

    await update("qwen3.8-27b", { enabled: false });
    tab.send("r2", "Two");
    await tab.waitForEnd("r2");

    await vi.waitFor(async () => {
      const [own, replaced] = await answers(id);
      expect(own).toMatchObject({ modelId: QWEN });
      expect(own).not.toHaveProperty("unavailableModel");
      expect(replaced).toMatchObject({ modelId: GPT, unavailableModel: "Qwen 3.8 27B" });
    });
  });

  it("ignores a model that the browser sends with the message", async () => {
    const id = await createConversation();
    const tab = await openTab(id);
    tab.send("r1", "One", { modelId: "qwen3.8-27b", model: "@cf/qwen/qwen3.8-27b" });
    await tab.waitForEnd("r1");
    await vi.waitFor(async () => expect(await answers(id)).toMatchObject([{ modelId: GPT }]));
  });
});

it("records the model that answered, and sends the system prompt and limits", async () => {
  await callAdmin("/settings", "PATCH", { systemPrompt: "Be brief." });
  await update("gpt-oss-120b", { fallbackModelId: "qwen3.8-27b" });
  await update("qwen3.8-27b", { maxOutputTokens: 4096 });
  const id = await createConversation();
  const parts: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "0" },
    { type: "text-delta", id: "0", delta: "Hi" },
    { type: "text-end", id: "0" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
      // What createAI reports when the fallback answered.
      providerMetadata: { cloudflare: { model: "@cf/qwen/qwen3.8-27b" } },
    },
  ];
  const model = new MockLanguageModelV4({
    modelId: "@cf/openai/gpt-oss-120b",
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      }),
    }),
  });
  const createModel = vi.fn(() => model);
  await withAgent(id, (agent) => {
    agent.createModel = createModel;
  });
  const tab = await openTab(id);
  tab.send("r1", "Hello");
  await tab.waitForEnd("r1");

  expect(createModel).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ id: "gpt-oss-120b", reasoningEffort: "medium" }),
    [expect.objectContaining({ id: "qwen3.8-27b" })],
  );
  const [call] = model.doStreamCalls;
  expect(call.maxOutputTokens).toBe(4096);
  expect(call.prompt[0]).toMatchObject({ role: "system", content: "Be brief." });
  await vi.waitFor(async () =>
    expect(await answers(id)).toMatchObject([{ modelId: "@cf/qwen/qwen3.8-27b" }]),
  );
});

describe("the fallbacks", () => {
  const fallbacks = async (hasImages = false) =>
    (await resolveModel(db, null, { hasImages })).fallbacks.map(({ id }) => id);

  it("leave out disabled models", async () => {
    await update("gpt-oss-120b", { fallbackModelId: "glm-5.3" });
    await update("glm-5.3", { fallbackModelId: "qwen3.8-27b" });
    expect(await fallbacks()).toEqual(["qwen3.8-27b"]);
  });

  it("leave out models that cannot read images when the turn has one", async () => {
    await setDefault("qwen3.8-27b");
    await update("qwen3.8-27b", { fallbackModelId: "gpt-oss-120b" });
    expect(await fallbacks()).toEqual(["gpt-oss-120b"]);
    expect(await fallbacks(true)).toEqual([]);
  });

  it("stop at a loop that is already in the database", async () => {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE models SET fallback_model_id = 'qwen3.8-27b' WHERE id = 'gpt-oss-120b'",
      ),
      env.DB.prepare(
        "UPDATE models SET fallback_model_id = 'gpt-oss-120b' WHERE id = 'qwen3.8-27b'",
      ),
    ]);
    expect(await fallbacks()).toEqual(["qwen3.8-27b"]);
  });
});
