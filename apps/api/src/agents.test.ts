import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { Agent, Conversation } from "@chatbot-ai/shared/schemas";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callAdmin, resetModels } from "./test-admin";
import { env, fetchWorker, openTab, request, savedMessages, withAgent } from "./test-chat";

const GPT = "mock:@cf/openai/gpt-oss-120b";
const QWEN = "mock:@cf/qwen/qwen3.8-27b";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

const addAgent = async (userId: string, body: Record<string, unknown> = {}) => {
  const response = await request(
    "/api/agents",
    userId,
    json("POST", { name: "Helper", instructions: "Answer like a pirate.", ...body }),
  );
  expect(response.status).toBe(201);
  return response.json<Agent>();
};

const startChat = (userId: string, agentId: string) =>
  request("/api/conversations", userId, json("POST", { agentId }));

const chatWith = async (userId: string, agentId: string) => {
  const response = await startChat(userId, agentId);
  expect(response.status).toBe(201);
  return (await response.json<Conversation>()).id;
};

/** A model that answers "Hi" and keeps every call it gets. */
const spyOnModel = async (id: string) => {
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
    },
  ];
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      }),
    }),
  });
  await withAgent(id, (agent) => {
    agent.createModel = () => model;
  });
  return model;
};

const systemOf = (model: MockLanguageModelV4, call: number) =>
  model.doStreamCalls[call]?.prompt.find(({ role }) => role === "system")?.content;

const answers = async (id: string, userId: string) =>
  (await savedMessages(id, userId))
    .filter(({ role }) => role === "assistant")
    .map(({ metadata }) => metadata);

const ask = async (id: string, userId: string, requestId: string) => {
  const tab = await openTab(id, userId);
  tab.send(requestId, "Hello");
  const end = await tab.waitForEnd(requestId);
  tab.close();
  return end;
};

beforeEach(resetModels);

describe("another user's agent", () => {
  it("is a 404 on reading, editing, deleting and starting a chat, and stays unchanged", async () => {
    const agent = await addAgent("ann");
    const attempts = [
      await request(`/api/agents/${agent.id}`, "ben"),
      await request(`/api/agents/${agent.id}`, "ben", json("PATCH", { name: "Mine now" })),
      await request(`/api/agents/${agent.id}`, "ben", { method: "DELETE" }),
      await startChat("ben", agent.id),
    ];
    for (const response of attempts) expect(response.status).toBe(404);

    expect(await (await request("/api/agents", "ben")).json()).toEqual({ agents: [] });
    expect(await (await request(`/api/agents/${agent.id}`, "ann")).json()).toEqual(agent);
    const { results } = await env.DB.prepare(
      "SELECT 1 FROM conversations WHERE user_id = 'ben'",
    ).all();
    expect(results).toEqual([]);
  });

  it("looks the same as one that does not exist", async () => {
    const id = crypto.randomUUID();
    expect((await request(`/api/agents/${id}`, "ann")).status).toBe(404);
    expect((await request(`/api/agents/${id}`, "ann", json("PATCH", { name: "x" }))).status).toBe(
      404,
    );
    expect((await request(`/api/agents/${id}`, "ann", { method: "DELETE" })).status).toBe(404);
    expect((await startChat("ann", id)).status).toBe(404);
  });

  it("needs a session on every route", async () => {
    const agent = await addAgent("ann");
    const headers = { Origin: "http://localhost:5173" };
    const attempts = [
      await fetchWorker("/api/agents"),
      await fetchWorker("/api/agents", { ...json("POST", { name: "x" }), headers }),
      await fetchWorker(`/api/agents/${agent.id}`),
      await fetchWorker(`/api/agents/${agent.id}`, { ...json("PATCH", { name: "x" }), headers }),
      await fetchWorker(`/api/agents/${agent.id}`, { method: "DELETE", headers }),
    ];
    for (const response of attempts) expect(response.status).toBe(401);
  });
});

describe("the owner", () => {
  it("creates, lists, edits and deletes an agent", async () => {
    const agent = await addAgent("owner", {
      icon: "code",
      description: "Writes code",
      starters: ["Fix my bug"],
      modelId: "qwen3.8-27b",
    });
    expect(agent).toMatchObject({
      name: "Helper",
      icon: "code",
      description: "Writes code",
      instructions: "Answer like a pirate.",
      starters: ["Fix my bug"],
      modelId: "qwen3.8-27b",
    });
    expect(await (await request("/api/agents", "owner")).json()).toEqual({ agents: [agent] });

    const edited = await request(
      `/api/agents/${agent.id}`,
      "owner",
      json("PATCH", { modelId: null, name: " Coder " }),
    );
    expect(await edited.json()).toMatchObject({ name: "Coder", modelId: null, icon: "code" });

    expect((await request(`/api/agents/${agent.id}`, "owner", { method: "DELETE" })).status).toBe(
      204,
    );
    expect((await request(`/api/agents/${agent.id}`, "owner")).status).toBe(404);
    expect(await (await request("/api/agents", "owner")).json()).toEqual({ agents: [] });
  });

  it("cannot choose a disabled, unknown or provider model", async () => {
    for (const modelId of ["glm-5.3", "nope", "@cf/openai/gpt-oss-120b"]) {
      const response = await request("/api/agents", "picky", json("POST", { name: "x", modelId }));
      expect(response.status).toBe(400);
    }
    const agent = await addAgent("picky");
    const refused = await request(
      `/api/agents/${agent.id}`,
      "picky",
      json("PATCH", { modelId: "glm-5.3" }),
    );
    expect(refused.status).toBe(400);
    expect(await (await request(`/api/agents/${agent.id}`, "picky")).json()).toMatchObject({
      modelId: null,
    });
  });

  it("is held to the limits of its fields, and cannot set what only the server decides", async () => {
    const bodies = [
      {},
      { name: "   " },
      { name: "x".repeat(81) },
      { name: "x", instructions: "x".repeat(8001) },
      { name: "x", starters: ["1", "2", "3", "4", "5"] },
      { name: "x", starters: [""] },
      { name: "x", icon: "rocket" },
      { name: "x", userId: "someone" },
      { name: "x", id: crypto.randomUUID() },
    ];
    for (const body of bodies) {
      expect((await request("/api/agents", "limited", json("POST", body))).status).toBe(400);
    }
    const agent = await addAgent("limited");
    for (const body of [{}, { userId: "someone" }, { deletedAt: null }]) {
      const response = await request(`/api/agents/${agent.id}`, "limited", json("PATCH", body));
      expect(response.status).toBe(400);
    }
  });

  it("has at most 50 agents", async () => {
    const values = Array.from(
      { length: 50 },
      (_, index) =>
        `('${crypto.randomUUID()}', 'collector', 'Agent ${index}', '', '', '[]', ${index}, ${index})`,
    );
    await request("/api/agents", "collector");
    await env.DB.prepare(
      `INSERT INTO agents (id, user_id, name, description, instructions, starters, created_at, updated_at)
       VALUES ${values.join(", ")}`,
    ).run();
    const response = await request("/api/agents", "collector", json("POST", { name: "One more" }));
    expect(response.status).toBe(409);
  });
});

describe("a chat with an agent", () => {
  it("sends the instructions after the admin's prompt, and an edit on the next message", async () => {
    await callAdmin("/settings", "PATCH", { systemPrompt: "Be brief." });
    const agent = await addAgent("talker");
    const id = await chatWith("talker", agent.id);
    expect(await (await request(`/api/conversations/${id}`, "talker")).json()).toMatchObject({
      agentId: agent.id,
    });
    const model = await spyOnModel(id);

    await ask(id, "talker", "r1");
    expect(systemOf(model, 0)).toBe("Be brief.\n\nAnswer like a pirate.");

    await request(
      `/api/agents/${agent.id}`,
      "talker",
      json("PATCH", { instructions: "Answer like a poet." }),
    );
    await ask(id, "talker", "r2");
    expect(systemOf(model, 1)).toBe("Be brief.\n\nAnswer like a poet.");
  });

  it("uses the chat's own model, then the agent's, then the default when that is disabled", async () => {
    const agent = await addAgent("chooser", { modelId: "qwen3.8-27b" });
    const id = await chatWith("chooser", agent.id);
    await ask(id, "chooser", "r1");

    await request(
      `/api/conversations/${id}`,
      "chooser",
      json("PATCH", { modelId: "gpt-oss-120b" }),
    );
    await ask(id, "chooser", "r2");

    await request(`/api/conversations/${id}`, "chooser", json("PATCH", { modelId: null }));
    await env.DB.prepare("UPDATE models SET enabled = 0 WHERE id = 'qwen3.8-27b'").run();
    await ask(id, "chooser", "r3");

    await vi.waitFor(async () =>
      expect(await answers(id, "chooser")).toMatchObject([
        { modelId: QWEN },
        { modelId: GPT },
        { modelId: GPT, unavailableModel: "Qwen 3.8 27B" },
      ]),
    );
  });

  it("stays readable after the agent is deleted, and goes on without its instructions", async () => {
    const agent = await addAgent("keeper");
    const id = await chatWith("keeper", agent.id);
    const model = await spyOnModel(id);
    await ask(id, "keeper", "r1");
    expect(systemOf(model, 0)).toBe("Answer like a pirate.");

    await request(`/api/agents/${agent.id}`, "keeper", { method: "DELETE" });
    expect((await request(`/api/conversations/${id}`, "keeper")).status).toBe(200);
    await vi.waitFor(async () => expect(await savedMessages(id, "keeper")).toHaveLength(2));
    expect(await ask(id, "keeper", "r2")).toMatchObject({ done: true });
    expect(systemOf(model, 1)).toBeUndefined();

    // Only the name and icon stay, for the chats it answered in.
    const row = await env.DB.prepare("SELECT * FROM agents WHERE id = ?").bind(agent.id).first();
    expect(row).toMatchObject({ name: "Helper", instructions: "", deleted_at: expect.any(Number) });
    expect((await startChat("keeper", agent.id)).status).toBe(404);
  });

  it("counts the instructions toward the input budget", async () => {
    await env.DB.prepare(
      "UPDATE models SET context_tokens = 6000, max_output_tokens = 1000 WHERE id = 'gpt-oss-120b'",
    ).run();
    const agent = await addAgent("budget", { instructions: "x ".repeat(3990) });
    const id = await chatWith("budget", agent.id);
    const model = await spyOnModel(id);
    const tab = await openTab(id, "budget");
    for (const requestId of ["r1", "r2", "r3"]) {
      tab.send(requestId, `${requestId} ${"long words ".repeat(400)}`);
      await tab.waitForEnd(requestId);
    }
    // 5,000 tokens of input, of which the instructions take about 2,700, leave room for the
    // newest question only.
    const users = model.doStreamCalls[2]?.prompt.filter(({ role }) => role === "user");
    expect(users).toHaveLength(1);
  });
});
