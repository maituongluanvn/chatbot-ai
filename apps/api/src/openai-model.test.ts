import { streamText, type ToolSet } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeOf, describeError, getModel, type ModelChoice, statusOf } from "./models";
import { webSearch } from "./web-search";

const connection = {
  kind: "token",
  accountId: "a".repeat(32),
  gatewayId: "my-gateway",
  apiToken: "the-token",
} as const;
const sol: ModelChoice = { providerModelId: "openai/gpt-6.2-sol", reasoningEffort: "medium" };
const oss: ModelChoice = { providerModelId: "@cf/openai/gpt-oss-120b", reasoningEffort: "low" };
const RESPONSES = `https://api.cloudflare.com/client/v4/accounts/${connection.accountId}/ai/v1/responses`;

const events = (...list: object[]) =>
  new Response(list.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
    headers: { "Content-Type": "text/event-stream" },
  });
const created = {
  type: "response.created",
  response: { id: "resp_1", created_at: 1, model: "gpt-6.2-sol" },
};
const answer = (text: string) =>
  events(
    created,
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", id: "msg_1", phase: "final_answer" },
    },
    { type: "response.output_text.delta", item_id: "msg_1", output_index: 0, delta: text },
    {
      type: "response.output_item.done",
      output_index: 0,
      item: { type: "message", id: "msg_1", phase: "final_answer" },
    },
    {
      type: "response.completed",
      response: { usage: { input_tokens: 45, output_tokens: 111 } },
    },
  );
const failed = () =>
  events(created, {
    type: "response.failed",
    sequence_number: 1,
    response: { error: { code: "server_error", message: "It broke" }, usage: null },
  });
const chatAnswer = (text: string) =>
  events({ choices: [{ index: 0, delta: { content: text }, finish_reason: "stop" }] });
const refusal = (status: number, code: number) =>
  Response.json({ success: false, errors: [{ code, message: "No" }] }, { status });

const fetched = vi.fn<(request: Request) => Promise<Response>>();
beforeEach(() => {
  fetched.mockReset();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
    fetched(new Request(input, init)),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const ask = (
  model: ModelChoice,
  fallbacks: ModelChoice[] = [],
  abortSignal?: AbortSignal,
  search?: ReturnType<typeof webSearch>,
) => {
  const errors: unknown[] = [];
  const result = streamText({
    model: getModel(connection, model, fallbacks),
    instructions: "Be brief.",
    prompt: "Hello",
    maxOutputTokens: 512,
    maxRetries: 0,
    abortSignal,
    tools: search?.tools as ToolSet | undefined,
    providerOptions: search?.providerOptions,
    onError: ({ error }) => {
      errors.push(error);
    },
  });
  return { result, errors };
};

describe("a model of OpenAI", () => {
  it("is called at Cloudflare's Responses address with the Cloudflare token", async () => {
    fetched.mockImplementation(async () => answer("Hi"));
    const { result } = ask(sol);
    expect(await result.text).toBe("Hi");
    expect(await result.usage).toMatchObject({ inputTokens: 45, outputTokens: 111 });

    expect(fetched).toHaveBeenCalledOnce();
    const [request] = fetched.mock.calls[0];
    expect(request.method).toBe("POST");
    expect(request.url).toBe(RESPONSES);
    expect(request.headers.get("Authorization")).toBe("Bearer the-token");
    expect(request.headers.get("cf-aig-gateway-id")).toBe("my-gateway");
    expect(await request.json()).toMatchObject({
      model: "openai/gpt-6.2-sol",
      max_output_tokens: 512,
      reasoning: { effort: "medium" },
      stream: true,
    });
  });

  it("is kept out of the logs, the cache and OpenAI's storage", async () => {
    fetched.mockImplementation(async () => answer("Hi"));
    await ask(sol).result.text;
    const [request] = fetched.mock.calls[0];
    expect(request.headers.get("cf-aig-collect-log")).toBe("false");
    expect(request.headers.get("cf-aig-skip-cache")).toBe("true");
    expect(await request.json()).toMatchObject({ store: false });
  });

  it("gets no reasoning effort when it cannot reason", async () => {
    fetched.mockImplementation(async () => answer("Hi"));
    await ask({ ...sol, providerModelId: "openai/gpt-4o" }).result.text;
    expect(await fetched.mock.calls[0][0].json()).not.toHaveProperty("reasoning");
  });

  it("says which model answered, in the spelling of the models table", async () => {
    fetched.mockImplementation(async () => answer("Hi"));
    expect(getModel(connection, sol).modelId).toBe("openai/gpt-6.2-sol");
    const metadata = await ask(sol).result.providerMetadata;
    expect(metadata?.cloudflare?.model).toBe("openai/gpt-6.2-sol");
  });

  it("gives Cloudflare's own code when it is refused, and no part of the prompt", async () => {
    fetched.mockImplementation(async () => refusal(402, 2052));
    const { result, errors } = ask(sol);
    await result.consumeStream();
    expect(statusOf(errors[0])).toBe(402);
    expect(codeOf(errors[0])).toBe(2052);
    expect(describeError(errors[0])).toBe("AI_APICallError 402 code 2052");
  });

  it("stops at Cloudflare too when the user presses Stop", async () => {
    const stop = new AbortController();
    let signal: AbortSignal | undefined;
    fetched.mockImplementation(async (request) => {
      signal = request.signal;
      return answer("Hi");
    });
    await ask(sol, [], stop.signal).result.text;
    expect(signal?.aborted).toBe(false);
    stop.abort();
    expect(signal?.aborted).toBe(true);
  });
});

describe("a fallback next to a model of OpenAI", () => {
  it.each([
    ["is refused", () => refusal(402, 2052)],
    ["fails before its first word", failed],
    [
      "fails after it reasoned unseen",
      () =>
        events(
          created,
          {
            type: "response.output_item.added",
            output_index: 0,
            item: { type: "reasoning", id: "rs_1", encrypted_content: "x" },
          },
          {
            type: "response.output_item.done",
            output_index: 0,
            item: { type: "reasoning", id: "rs_1", encrypted_content: "x" },
          },
          {
            type: "response.failed",
            sequence_number: 3,
            response: { error: { code: "server_error", message: "It broke" }, usage: null },
          },
        ),
    ],
  ])("answers when the model %s", async (_, fail) => {
    fetched.mockImplementation(async ({ url }) =>
      url === RESPONSES ? fail() : chatAnswer("From the fallback"),
    );
    const { result, errors } = ask(sol, [oss]);
    expect(await result.text).toBe("From the fallback");
    expect((await result.providerMetadata)?.cloudflare?.model).toBe(oss.providerModelId);
    expect(errors).toEqual([]);
  });

  it("can be the model of OpenAI", async () => {
    fetched.mockImplementation(async ({ url }) =>
      url === RESPONSES ? answer("From OpenAI") : refusal(403, 5035),
    );
    const { result } = ask(oss, [sol]);
    expect(await result.text).toBe("From OpenAI");
    expect((await result.providerMetadata)?.cloudflare?.model).toBe("openai/gpt-6.2-sol");
  });

  it("is not asked once the answer has begun", async () => {
    fetched.mockImplementation(async () =>
      events(
        created,
        {
          type: "response.output_item.added",
          output_index: 0,
          item: { type: "message", id: "msg_1" },
        },
        { type: "response.output_text.delta", item_id: "msg_1", output_index: 0, delta: "Half" },
        {
          type: "response.failed",
          sequence_number: 3,
          response: { error: { code: "server_error", message: "It broke" }, usage: null },
        },
      ),
    );
    const { result } = ask(sol, [oss]);
    let text = "";
    for await (const delta of result.textStream) text += delta;
    expect(text).toBe("Half");
    expect(fetched).toHaveBeenCalledOnce();
  });

  it("is not asked after Stop", async () => {
    const stop = new AbortController();
    fetched.mockImplementation(async () => {
      stop.abort();
      throw new DOMException("Stopped", "AbortError");
    });
    await ask(sol, [oss], stop.signal).result.consumeStream();
    expect(fetched).toHaveBeenCalledOnce();
  });

  it("leaves the last error when every model fails", async () => {
    fetched.mockImplementation(async ({ url }) =>
      url === RESPONSES ? refusal(402, 2052) : refusal(429, 3040),
    );
    const { result, errors } = ask(sol, [oss]);
    await result.consumeStream();
    expect(statusOf(errors[0])).toBe(429);
  });
});

describe("a web search", () => {
  const search = webSearch(3, new Date("2026-12-29T14:00:00Z"));
  const searched = () =>
    events(
      created,
      {
        type: "response.output_item.added",
        output_index: 0,
        item: { type: "web_search_call", id: "ws_1", status: "in_progress" },
      },
      {
        type: "response.output_item.done",
        output_index: 0,
        item: {
          type: "web_search_call",
          id: "ws_1",
          status: "completed",
          action: { type: "search", query: "news", queries: ["news"] },
        },
      },
      {
        type: "response.output_item.added",
        output_index: 1,
        item: { type: "message", id: "msg_1" },
      },
      { type: "response.output_text.delta", item_id: "msg_1", output_index: 1, delta: "News" },
      {
        type: "response.output_text.annotation.added",
        item_id: "msg_1",
        output_index: 1,
        content_index: 0,
        annotation_index: 0,
        annotation: {
          type: "url_citation",
          start_index: 0,
          end_index: 4,
          url: "https://example.com/news",
          title: "The news",
        },
      },
      {
        type: "response.output_item.done",
        output_index: 1,
        item: { type: "message", id: "msg_1" },
      },
      {
        type: "response.completed",
        response: { usage: { input_tokens: 9000, output_tokens: 50 } },
      },
    );

  it("is offered to the model of OpenAI, with a limit, and gives the cited pages", async () => {
    fetched.mockImplementation(async () => searched());
    const { result, errors } = ask(sol, [], undefined, search);
    expect(await result.text).toBe("News");
    expect(errors).toEqual([]);
    expect(await result.sources).toMatchObject([
      { url: "https://example.com/news", title: "The news" },
    ]);
    const body = await fetched.mock.calls[0][0].json<Record<string, unknown>>();
    expect(body).toMatchObject({
      tools: [{ type: "web_search_preview" }],
      max_tool_calls: 3,
      store: false,
      reasoning: { effort: "medium" },
    });
  });

  it("is not offered to a fallback of another company", async () => {
    fetched.mockImplementation(async ({ url }) =>
      url === RESPONSES ? refusal(503, 7005) : chatAnswer("From the fallback"),
    );
    expect(await ask(sol, [oss], undefined, search).result.text).toBe("From the fallback");
    const [, other] = fetched.mock.calls;
    expect(await other[0].text()).not.toMatch(/web_search|"tools"/);
  });
});
