import { runInDurableObject } from "cloudflare:test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { Conversation, Memory, Project } from "@chatbot-ai/shared/schemas";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { writeMemories } from "./memory";
import { resetModels } from "./test-admin";
import { env, fetchWorker, openTab, request, withAgent } from "./test-chat";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

const addProject = async (userId: string, name = "Thesis") => {
  const response = await request("/api/projects", userId, json("POST", { name }));
  expect(response.status).toBe(201);
  return response.json<Project>();
};

const startChat = (userId: string, body: Record<string, unknown>) =>
  request("/api/conversations", userId, json("POST", body));

const chatIn = async (userId: string, projectId: string) => {
  const response = await startChat(userId, { projectId });
  expect(response.status).toBe(201);
  return (await response.json<Conversation>()).id;
};

const store = (id: string) => env.ProjectStore.get(env.ProjectStore.idFromName(id));

const addMemories = (id: string, texts: string[]) =>
  runInDurableObject(store(id), (instance) =>
    instance.addMemories(
      texts.map((text, index) => ({
        id: crypto.randomUUID(),
        text,
        sourceConversationId: null,
        createdAt: index + 1,
      })),
    ),
  );

const memoriesOf = async (userId: string, id: string): Promise<Memory[]> =>
  (await (await request(`/api/projects/${id}/memories`, userId)).json<{ memories: Memory[] }>())
    .memories;

const mockUsage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

const generate = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: "stop" },
  usage: mockUsage,
  warnings: [],
});

const STREAM: LanguageModelV4StreamPart[] = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "0" },
  { type: "text-delta", id: "0", delta: "Hi" },
  { type: "text-end", id: "0" },
  { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: mockUsage },
];

/** Answers "Hi", names the chat as usual, and replies to the memory call with these lines. */
const modelThatSaves = async (id: string, lines: string) => {
  const mock = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of STREAM) controller.enqueue(part);
          controller.close();
        },
      }),
    }),
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt ?? "");
      return generate(/List the facts/i.test(prompt) ? lines : "Mock title");
    },
  });
  await withAgent(id, (agent) => {
    agent.createModel = () => mock;
  });
  return mock;
};

/** A model that only answers, so that saving a fact fails and is logged. */
const modelThatAnswers = async (id: string) => {
  const mock = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of STREAM) controller.enqueue(part);
          controller.close();
        },
      }),
    }),
  });
  await withAgent(id, (agent) => {
    agent.createModel = () => mock;
  });
  return mock;
};

const systemOf = (model: MockLanguageModelV4, call: number) => {
  const system = model.doStreamCalls[call]?.prompt.find(({ role }) => role === "system");
  return typeof system?.content === "string" ? system.content : "";
};

const ask = async (id: string, userId: string, requestId: string) => {
  const tab = await openTab(id, userId);
  tab.send(requestId, "Hello");
  const end = await tab.waitForEnd(requestId);
  tab.close();
  return end;
};

beforeEach(resetModels);

describe("another user's memory", () => {
  it("is a 404 on reading, editing and deleting, and stays unchanged", async () => {
    const project = await addProject("pia");
    await addMemories(project.id, ["Uses metric units."]);
    const [memory] = await memoriesOf("pia", project.id);
    expect(memory).toBeDefined();

    const attempts = [
      await request(`/api/projects/${project.id}/memories`, "paul"),
      await request(
        `/api/projects/${project.id}/memories/${memory.id}`,
        "paul",
        json("PATCH", { text: "Mine now" }),
      ),
      await request(`/api/projects/${project.id}/memories/${memory.id}`, "paul", {
        method: "DELETE",
      }),
    ];
    for (const response of attempts) expect(response.status).toBe(404);
    expect(await memoriesOf("pia", project.id)).toMatchObject([{ text: "Uses metric units." }]);
  });

  it("looks the same as a project that does not exist", async () => {
    const id = crypto.randomUUID();
    const memoryId = crypto.randomUUID();
    expect((await request(`/api/projects/${id}/memories`, "pia")).status).toBe(404);
    expect(
      (
        await request(
          `/api/projects/${id}/memories/${memoryId}`,
          "pia",
          json("PATCH", { text: "x" }),
        )
      ).status,
    ).toBe(404);
    expect(
      (await request(`/api/projects/${id}/memories/${memoryId}`, "pia", { method: "DELETE" }))
        .status,
    ).toBe(404);
  });

  it("needs a session on every route", async () => {
    const project = await addProject("pia");
    const memoryId = crypto.randomUUID();
    const headers = { Origin: "http://localhost:5173" };
    const attempts = [
      await fetchWorker(`/api/projects/${project.id}/memories`),
      await fetchWorker(`/api/projects/${project.id}/memories/${memoryId}`, {
        ...json("PATCH", { text: "x" }),
        headers,
      }),
      await fetchWorker(`/api/projects/${project.id}/memories/${memoryId}`, {
        method: "DELETE",
        headers,
      }),
    ];
    for (const response of attempts) expect(response.status).toBe(401);
  });
});

describe("saving a fact", () => {
  it("saves it after an answer, sends it to the tabs, and lists it", async () => {
    const project = await addProject("saver");
    const id = await chatIn("saver", project.id);
    await modelThatSaves(id, "- The user prefers metric units.");

    const tab = await openTab(id, "saver");
    tab.send("r1", "I always use metric units.");
    const frame = await tab.waitFor(({ type }) => type === "chatbot_memory");
    expect(frame).toMatchObject({
      projectId: project.id,
      memories: [{ text: "The user prefers metric units." }],
    });

    const [memory] = await memoriesOf("saver", project.id);
    expect(memory).toMatchObject({
      text: "The user prefers metric units.",
      sourceConversationId: id,
    });
    expect(await (await request(`/api/projects/${project.id}`, "saver")).json()).toMatchObject({
      usesMemory: true,
    });
  });

  it("counts the call as usage, but not as a message", async () => {
    const project = await addProject("counter");
    const id = await chatIn("counter", project.id);
    await modelThatSaves(id, "The user writes a thesis.");
    await ask(id, "counter", "r1");
    await vi.waitFor(async () => {
      const row = await env.DB.prepare(
        "SELECT kind, status FROM usage_events WHERE request_id LIKE ? AND kind = 'memory'",
      )
        .bind(`%:memory`)
        .first();
      expect(row).toMatchObject({ kind: "memory", status: "completed" });
    });
    const daily = await env.DB.prepare("SELECT SUM(messages) AS messages FROM usage_daily").first<{
      messages: number;
    }>();
    expect(daily?.messages).toBe(1);
  });

  it("keeps the text out of D1 and the logs", async () => {
    const project = await addProject("secret");
    const id = await chatIn("secret", project.id);
    await modelThatSaves(id, "The user's thesis is QZXW-marker.");
    const logger = { info: vi.fn(), error: vi.fn() };
    await withAgent(id, (agent) => {
      agent.logger = logger;
    });
    await ask(id, "secret", "r1");
    await vi.waitFor(async () => expect(await memoriesOf("secret", project.id)).toHaveLength(1));

    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'",
    ).all<{ name: string }>();
    for (const { name } of results) {
      const rows = await env.DB.prepare(`SELECT * FROM "${name}"`).all();
      expect(JSON.stringify(rows.results)).not.toContain("QZXW-marker");
    }
    expect(JSON.stringify([logger.info.mock.calls, logger.error.mock.calls])).not.toContain(
      "QZXW-marker",
    );
  });

  it("saves nothing when memory is off, and sends nothing", async () => {
    const project = await addProject("quiet");
    expect(
      (await request(`/api/projects/${project.id}`, "quiet", json("PATCH", { usesMemory: false })))
        .status,
    ).toBe(200);
    const id = await chatIn("quiet", project.id);
    await modelThatSaves(id, "The user prefers metric units.");
    await ask(id, "quiet", "r1");
    // The call is skipped, so there is nothing to wait for but the usage row of the answer.
    expect(await memoriesOf("quiet", project.id)).toEqual([]);
    const row = await env.DB.prepare("SELECT 1 FROM usage_events WHERE kind = 'memory'").first();
    expect(row).toBeNull();
  });
});

describe("using a fact", () => {
  it("sends it in another chat of the project, with another model, and never outside", async () => {
    const project = await addProject("writer");
    await addMemories(project.id, ["The thesis is about rice farming."]);

    const inside = await chatIn("writer", project.id);
    const moved = await request(
      `/api/conversations/${inside}`,
      "writer",
      json("PATCH", { modelId: "qwen3.8-27b" }),
    );
    expect(moved.status).toBe(200);
    const model = await modelThatAnswers(inside);
    await ask(inside, "writer", "r1");
    expect(systemOf(model, 0)).toContain("The thesis is about rice farming.");
    // The chat kept its own model, and that one answered with the fact.
    expect(await (await request(`/api/conversations/${inside}`, "writer")).json()).toMatchObject({
      modelId: "qwen3.8-27b",
    });

    const outside = (await (await startChat("writer", {})).json<Conversation>()).id;
    const other = await modelThatAnswers(outside);
    await ask(outside, "writer", "r2");
    expect(systemOf(other, 0)).not.toContain("rice farming");
  });

  it("sends an edit next, and stops sending a deleted one", async () => {
    const project = await addProject("editor");
    await addMemories(project.id, ["Lives in Hue.", "Works at a bank."]);
    const [first, second] = await memoriesOf("editor", project.id);
    const id = await chatIn("editor", project.id);
    const model = await modelThatAnswers(id);

    const edited = await request(
      `/api/projects/${project.id}/memories/${first.id}`,
      "editor",
      json("PATCH", { text: "Lives in Da Nang." }),
    );
    expect(await edited.json()).toMatchObject({ text: "Lives in Da Nang." });
    const removed = await request(`/api/projects/${project.id}/memories/${second.id}`, "editor", {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);

    await ask(id, "editor", "r1");
    expect(systemOf(model, 0)).toContain("Lives in Da Nang.");
    expect(systemOf(model, 0)).not.toContain("Hue");
    expect(systemOf(model, 0)).not.toContain("bank");
  });

  it("stays within its budget, however long the project gets", async () => {
    const project = await addProject("long");
    await addMemories(
      project.id,
      Array.from({ length: 40 }, (_, index) => `${index}: ${"x".repeat(490)}`),
    );
    const id = await chatIn("long", project.id);
    const model = await modelThatAnswers(id);
    await ask(id, "long", "r1");
    const system = systemOf(model, 0);
    expect(system).toContain("39:");
    expect(system.length).toBeLessThan(2_000 * 3 + 400);
  });
});

describe("the store", () => {
  it("keeps at most 200 memories, and drops the oldest first", async () => {
    const project = await addProject("collector");
    await addMemories(
      project.id,
      Array.from({ length: 205 }, (_, index) => `Fact ${index}`),
    );
    const memories = await memoriesOf("collector", project.id);
    expect(memories).toHaveLength(200);
    const texts = memories.map(({ text }) => text);
    expect(texts).toContain("Fact 204");
    expect(texts).not.toContain("Fact 4");
  });

  it("is cleared with its project, and exported with the account", async () => {
    const project = await addProject("leaver");
    await addMemories(project.id, ["Mine to take."]);
    const exported = await (await request("/api/account/export", "leaver")).json<{
      projects: { id: string; memories: Memory[] }[];
    }>();
    expect(exported.projects).toMatchObject([
      { id: project.id, memories: [{ text: "Mine to take." }] },
    ]);

    const response = await request("/api/account", "leaver", {
      method: "DELETE",
      body: JSON.stringify({ email: "leaver@example.test" }),
    });
    expect(response.status).toBe(204);
    await vi.waitFor(async () => {
      const row = await env.DB.prepare("SELECT 1 FROM projects WHERE user_id = 'leaver'").first();
      expect(row).toBeNull();
    });
    expect(await runInDurableObject(store(project.id), (instance) => instance.hasData())).toBe(
      false,
    );
  });
});

describe("reading the model's list", () => {
  const model = (text: string) => {
    const mock = new MockLanguageModelV4({
      doGenerate: async () => generate(text),
    });
    return mock;
  };
  const messages = [
    { id: "m1", role: "user" as const, parts: [{ type: "text" as const, text: "I live in Hue." }] },
    {
      id: "m2",
      role: "assistant" as const,
      parts: [{ type: "text" as const, text: "Noted." }],
    },
  ];

  it("takes bullets and numbers off, and drops NONE and repeats", async () => {
    const { texts } = await writeMemories(
      model("NONE\n- Lives in Hue.\n1. Lives in Hue.\n* Works at a bank."),
      messages,
    );
    expect(texts).toEqual(["Lives in Hue.", "Works at a bank."]);
  });

  it("keeps five at most, each within its length", async () => {
    const lines = Array.from({ length: 9 }, (_, index) => `Fact ${index} ${"y".repeat(600)}`);
    const { texts } = await writeMemories(model(lines.join("\n")), messages);
    expect(texts).toHaveLength(5);
    for (const text of texts) expect(text.length).toBeLessThanOrEqual(500);
  });

  it("saves nothing when the exchange has no question", async () => {
    const { texts, tokens } = await writeMemories(model("- Something."), []);
    expect(texts).toEqual([]);
    expect(tokens).toEqual({ input: 0, output: 0 });
  });
});
