import { schema } from "@chatbot-ai/db/schema";
import type { AdminSettings } from "@chatbot-ai/shared/admin";
import type { ChatMessage } from "@chatbot-ai/shared/schemas";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMockModel, type getModel } from "./models";
import { callAdmin, resetModels } from "./test-admin";
import { createConversation, env, openTab, savedMessages, textOf, withAgent } from "./test-chat";
import { reservedForSearches, searchFee, webSearch, withoutSearches } from "./web-search";

const db = drizzle(env.DB, { schema });
const ID = "openai-gpt-test";
const PRICES = { inputPrice: 8, outputPrice: 40 };
const FEE = 10_000;
// What the mock says it used.
const TOKENS_COST = 10 * PRICES.inputPrice + 20 * PRICES.outputPrice;

const chatEvent = async () =>
  (await db.select().from(schema.usageEvents)).find(({ kind }) => kind === "chat");

/** A chat whose calls to the model are recorded. */
async function open() {
  const id = await createConversation();
  const calls: { tools: number; prompt: string; most: unknown }[] = [];
  const createModel: typeof getModel = (_connection, { providerModelId }) => {
    const model = getMockModel(providerModelId);
    return {
      ...model,
      doStream: (options) => {
        calls.push({
          tools: options.tools?.length ?? 0,
          prompt: JSON.stringify(options.prompt),
          most: options.providerOptions?.openai?.maxToolCalls,
        });
        return model.doStream(options);
      },
    };
  };
  await withAgent(id, (agent) => {
    agent.createModel = createModel;
  });
  const tab = await openTab(id);
  const ask = async (requestId: string, text: string) => {
    tab.send(requestId, text);
    return tab.waitForEnd(requestId);
  };
  return { id, tab, calls, ask };
}

const lastAnswer = (id: string) =>
  vi.waitFor(async () => {
    const answer = (await savedMessages(id)).findLast(({ role }) => role === "assistant");
    if (!answer) throw new Error("No answer yet");
    return answer;
  });
const typesOf = ({ parts }: ChatMessage) => parts.map(({ type }) => type);

beforeEach(async () => {
  await resetModels();
  await env.DB.prepare(
    `INSERT INTO models (id, provider_model_id, label, context_tokens, max_output_tokens,
       input_price, output_price, supports_tools, enabled, health)
     VALUES (?1, 'openai/gpt-test', 'Test', 128000, 8192, ?2, ?3, 1, 1, 'ok')
     ON CONFLICT (id) DO UPDATE SET supports_tools = 1, enabled = 1, health = 'ok'`,
  )
    .bind(ID, PRICES.inputPrice, PRICES.outputPrice)
    .run();
  await callAdmin("/settings", "PATCH", { defaultModelId: ID });
});

describe("a chat with a model that can search", () => {
  it("keeps the search and its sources with the answer, and tells the model the date", async () => {
    const { id, ask, calls } = await open();
    expect((await ask("r1", "What is the news?")).error).not.toBe(true);
    const answer = await lastAnswer(id);
    expect(typesOf(answer)).toEqual(
      expect.arrayContaining(["tool-web_search", "source-url", "text"]),
    );
    expect(textOf(answer)).toBe("Mock response to: What is the news?");
    expect(calls[0]).toMatchObject({ tools: 1, most: 3 });
    expect(calls[0].prompt).toContain(`Today is ${new Date().toISOString().slice(0, 10)}`);
  });

  it("adds the fee of each search to the cost", async () => {
    const { ask } = await open();
    await ask("r1", "What is the news?");
    await vi.waitFor(async () =>
      expect(await chatEvent()).toMatchObject({
        status: "completed",
        costMicros: TOKENS_COST + FEE,
      }),
    );
  });

  it("costs no fee when it does not search", async () => {
    const { ask } = await open();
    await ask("r1", "Hello");
    await vi.waitFor(async () =>
      expect(await chatEvent()).toMatchObject({ status: "completed", costMicros: TOKENS_COST }),
    );
  });

  it("goes on with a model that has no search, without the searches of before", async () => {
    const { ask, calls } = await open();
    await ask("r1", "What is the news?");
    await callAdmin("/settings", "PATCH", { defaultModelId: "gpt-oss-120b" });
    expect((await ask("r2", "And the news now?")).error).not.toBe(true);
    const next = calls.at(-1);
    expect(next?.tools).toBe(0);
    expect(next?.prompt).toContain("Mock response to: What is the news?");
    expect(next?.prompt).not.toMatch(/tool-call|tool-result|web_search|You can search/);
  });
});

it("leaves out an answer that was stopped during its search", () => {
  const text = (id: string, role: "user" | "assistant") =>
    ({ id, role, parts: [{ type: "text", text: id }] }) as ChatMessage;
  const stopped = {
    id: "stopped",
    role: "assistant",
    parts: [
      { type: "step-start" },
      { type: "tool-web_search", toolCallId: "1", state: "input-available", input: {} },
    ],
  } as unknown as ChatMessage;
  const kept = withoutSearches([text("q1", "user"), stopped, text("q2", "user")]);
  expect(kept.map(({ id }) => id)).toEqual(["q1", "q2"]);
});

describe("no search is offered", () => {
  const toolsOf = async () => {
    const { ask, calls } = await open();
    await ask("r1", "What is the news?");
    return calls[0].tools;
  };

  it("when an admin sets the searches to 0", async () => {
    expect(await toolsOf()).toBe(1);
    expect((await callAdmin("/settings", "PATCH", { webSearches: 0 })).status).toBe(200);
    expect(await toolsOf()).toBe(0);
  });

  it("to a model that is not marked as using tools", async () => {
    await callAdmin(`/models/${ID}`, "PATCH", { supportsTools: false });
    expect(await toolsOf()).toBe(0);
  });

  it("to a model of another company or of Workers AI", async () => {
    await callAdmin("/settings", "PATCH", { defaultModelId: "gpt-oss-120b" });
    expect(await toolsOf()).toBe(0);
  });
});

describe("the setting", () => {
  it("is 3 until an admin changes it, within 0 and 10", async () => {
    const read = async () => (await callAdmin("/settings")).json<AdminSettings>();
    expect((await read()).webSearches).toBe(3);
    for (const webSearches of [-1, 11, 1.5, "3", null]) {
      expect((await callAdmin("/settings", "PATCH", { webSearches })).status).toBe(400);
    }
    await callAdmin("/settings", "PATCH", { webSearches: 5 });
    expect((await read()).webSearches).toBe(5);
    expect(webSearch(5).providerOptions.openai.maxToolCalls).toBe(5);
  });
});

describe("the cost of searches", () => {
  it("is reserved before the answer, so that the site's limit holds", async () => {
    // Enough for the tokens of an answer without a search, but not for three searches.
    await callAdmin("/settings", "PATCH", { siteDailyCostUsd: 0.4 });
    const { ask, calls } = await open();
    expect((await ask("r1", "Hi")).body).toContain("site has reached its limit");
    expect(calls).toHaveLength(0);
    await callAdmin("/settings", "PATCH", { webSearches: 0 });
    expect((await ask("r2", "Hi")).error).not.toBe(true);
  });

  it("counts searches and not the pages that were opened after one", () => {
    const part = (type?: string) =>
      ({
        type: "tool-web_search",
        toolCallId: "1",
        state: "output-available",
        input: {},
        output: type ? { action: { type } } : {},
      }) as unknown as ChatMessage["parts"][number];
    expect(searchFee([part("search"), part("openPage"), part("findInPage"), part()])).toBe(2 * FEE);
    expect(searchFee([{ type: "text", text: "Hi" }])).toBe(0);
    expect(reservedForSearches(3, { inputPrice: 8 })).toBe(3 * (FEE + 64_000));
  });
});
