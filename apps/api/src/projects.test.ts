import { runInDurableObject } from "cloudflare:test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { schema } from "@chatbot-ai/db/schema";
import type { Conversation, Project, ProjectDetail } from "@chatbot-ai/shared/schemas";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { finishProjectDelete, retryProjectDeletes } from "./projects";
import { callAdmin, resetModels } from "./test-admin";
import { env, fetchWorker, openTab, request, withAgent } from "./test-chat";

const db = drizzle(env.DB, { schema });

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

const addProject = async (userId: string, name = "Thesis") => {
  const response = await request("/api/projects", userId, json("POST", { name }));
  expect(response.status).toBe(201);
  return response.json<Project>();
};

const setInstructions = (userId: string, id: string, instructions: string) =>
  request(`/api/projects/${id}`, userId, json("PATCH", { instructions }));

const startChat = (userId: string, body: Record<string, unknown>) =>
  request("/api/conversations", userId, json("POST", body));

const chatIn = async (userId: string, projectId: string) => {
  const response = await startChat(userId, { projectId });
  expect(response.status).toBe(201);
  return (await response.json<Conversation>()).id;
};

const store = (id: string) => env.ProjectStore.get(env.ProjectStore.idFromName(id));

const hasData = (id: string) => runInDurableObject(store(id), (instance) => instance.hasData());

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

const ask = async (id: string, userId: string, requestId: string) => {
  const tab = await openTab(id, userId);
  tab.send(requestId, "Hello");
  const end = await tab.waitForEnd(requestId);
  tab.close();
  return end;
};

const systemOf = (model: MockLanguageModelV4, call: number) =>
  model.doStreamCalls[call]?.prompt.find(({ role }) => role === "system")?.content;

beforeEach(resetModels);

describe("another user's project", () => {
  it("is a 404 on reading, editing and deleting, and stays unchanged", async () => {
    const project = await addProject("pia");
    await setInstructions("pia", project.id, "Cite sources.");
    const attempts = [
      await request(`/api/projects/${project.id}`, "paul"),
      await setInstructions("paul", project.id, "Mine now"),
      await request(`/api/projects/${project.id}`, "paul", json("PATCH", { archived: true })),
      await request(`/api/projects/${project.id}`, "paul", { method: "DELETE" }),
      await request(`/api/projects/${project.id}?chats=delete`, "paul", { method: "DELETE" }),
    ];
    for (const response of attempts) expect(response.status).toBe(404);

    expect(await (await request("/api/projects", "paul")).json()).toEqual({ projects: [] });
    expect(await (await request(`/api/projects/${project.id}`, "pia")).json()).toMatchObject({
      name: "Thesis",
      archivedAt: null,
      instructions: "Cite sources.",
    });
  });

  it("cannot hold a new chat, or one moved into it, and its chats are not listed", async () => {
    const project = await addProject("pia");
    const own = await chatIn("pia", project.id);
    expect((await startChat("paul", { projectId: project.id })).status).toBe(404);

    const created = await startChat("paul", {});
    const theirs = (await created.json<Conversation>()).id;
    const moved = await request(
      `/api/conversations/${theirs}`,
      "paul",
      json("PATCH", { projectId: project.id }),
    );
    expect(moved.status).toBe(400);
    expect(await (await request(`/api/conversations/${theirs}`, "paul")).json()).toMatchObject({
      projectId: null,
    });

    // Nor can anyone move the owner's chat out.
    const taken = await request(
      `/api/conversations/${own}`,
      "paul",
      json("PATCH", { projectId: null }),
    );
    expect(taken.status).toBe(404);

    const listed = await request(`/api/conversations?projectId=${project.id}`, "paul");
    expect(await listed.json()).toMatchObject({ conversations: [] });
  });

  it("looks the same as one that does not exist", async () => {
    const id = crypto.randomUUID();
    expect((await request(`/api/projects/${id}`, "pia")).status).toBe(404);
    expect((await setInstructions("pia", id, "x")).status).toBe(404);
    expect((await request(`/api/projects/${id}`, "pia", { method: "DELETE" })).status).toBe(404);
    expect((await startChat("pia", { projectId: id })).status).toBe(404);
  });

  it("needs a session on every route", async () => {
    const project = await addProject("pia");
    const headers = { Origin: "http://localhost:5173" };
    const attempts = [
      await fetchWorker("/api/projects"),
      await fetchWorker("/api/projects", { ...json("POST", { name: "x" }), headers }),
      await fetchWorker(`/api/projects/${project.id}`),
      await fetchWorker(`/api/projects/${project.id}`, {
        ...json("PATCH", { name: "x" }),
        headers,
      }),
      await fetchWorker(`/api/projects/${project.id}`, { method: "DELETE", headers }),
    ];
    for (const response of attempts) expect(response.status).toBe(401);
  });
});

describe("the owner", () => {
  it("creates, renames, archives and restores a project", async () => {
    const project = await addProject("owner");
    expect(project).toMatchObject({ name: "Thesis", usesMemory: true, archivedAt: null });
    const renamed = await request(
      `/api/projects/${project.id}`,
      "owner",
      json("PATCH", { name: " Paper " }),
    );
    expect(await renamed.json()).toMatchObject({ name: "Paper", instructions: "" });

    const archive = () =>
      request(`/api/projects/${project.id}`, "owner", json("PATCH", { archived: true }));
    const first = (await (await archive()).json<ProjectDetail>()).archivedAt;
    expect(first).toEqual(expect.any(Number));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await (await archive()).json<ProjectDetail>()).archivedAt).toBe(first);

    // Archived: listed, and no new chat in it.
    expect(await (await request("/api/projects", "owner")).json()).toMatchObject({
      projects: [{ id: project.id, archivedAt: first }],
    });
    expect((await startChat("owner", { projectId: project.id })).status).toBe(409);

    const restored = await request(
      `/api/projects/${project.id}`,
      "owner",
      json("PATCH", { archived: false }),
    );
    expect(await restored.json()).toMatchObject({ archivedAt: null });
    expect((await startChat("owner", { projectId: project.id })).status).toBe(201);
  });

  it("moves a chat into a project and out of it, and lists only the project's chats", async () => {
    const project = await addProject("mover");
    const inside = await chatIn("mover", project.id);
    const outside = (await (await startChat("mover", {})).json<Conversation>()).id;
    const list = async () =>
      (
        await (
          await request(`/api/conversations?projectId=${project.id}`, "mover")
        ).json<{
          conversations: Conversation[];
        }>()
      ).conversations.map(({ id }) => id);
    expect(await list()).toEqual([inside]);

    const move = (id: string, projectId: string | null) =>
      request(`/api/conversations/${id}`, "mover", json("PATCH", { projectId }));
    expect(await (await move(outside, project.id)).json()).toMatchObject({ projectId: project.id });
    expect((await list()).sort()).toEqual([inside, outside].sort());
    expect(await (await move(inside, null)).json()).toMatchObject({ projectId: null });
    expect(await list()).toEqual([outside]);
  });

  it("is held to the limits of the fields, and cannot set what only the server decides", async () => {
    for (const body of [{}, { name: " " }, { name: "x".repeat(81) }, { name: "x", userId: "y" }]) {
      expect((await request("/api/projects", "strict", json("POST", body))).status).toBe(400);
    }
    const project = await addProject("strict");
    for (const body of [{}, { instructions: "x".repeat(8001) }, { usesMemory: "yes" }]) {
      const response = await request(`/api/projects/${project.id}`, "strict", json("PATCH", body));
      expect(response.status).toBe(400);
    }
    const bad = await request(`/api/projects/${project.id}?chats=burn`, "strict", {
      method: "DELETE",
    });
    expect(bad.status).toBe(400);
  });

  it("has at most 100 projects", async () => {
    await request("/api/projects", "collector");
    const values = Array.from(
      { length: 100 },
      (_, index) => `('${crypto.randomUUID()}', 'collector', 'P ${index}', ${index}, ${index})`,
    );
    await env.DB.prepare(
      `INSERT INTO projects (id, user_id, name, created_at, updated_at) VALUES ${values.join(", ")}`,
    ).run();
    expect((await request("/api/projects", "collector", json("POST", { name: "x" }))).status).toBe(
      409,
    );
  });
});

describe("instructions", () => {
  it("live only in the project's store, never in D1", async () => {
    const project = await addProject("secret");
    const text = "Only in the Durable Object QZXW-marker";
    expect((await setInstructions("secret", project.id, text)).status).toBe(200);
    expect(
      await runInDurableObject(store(project.id), (instance) => instance.getInstructions()),
    ).toBe(text);
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'",
    ).all<{ name: string }>();
    for (const { name } of results) {
      const rows = await env.DB.prepare(`SELECT * FROM "${name}"`).all();
      expect(JSON.stringify(rows.results)).not.toContain("QZXW-marker");
    }
  });

  it("are sent with every chat of the project, after the admin's prompt, and an edit applies next", async () => {
    await callAdmin("/settings", "PATCH", { systemPrompt: "Be brief." });
    const project = await addProject("writer");
    await setInstructions("writer", project.id, "Use British spelling.");
    const id = await chatIn("writer", project.id);
    const model = await spyOnModel(id);
    await ask(id, "writer", "r1");
    expect(systemOf(model, 0)).toBe("Be brief.\n\nUse British spelling.");

    await setInstructions("writer", project.id, "Use American spelling.");
    await ask(id, "writer", "r2");
    expect(systemOf(model, 1)).toBe("Be brief.\n\nUse American spelling.");

    await request(`/api/conversations/${id}`, "writer", json("PATCH", { projectId: null }));
    await ask(id, "writer", "r3");
    expect(systemOf(model, 2)).toBe("Be brief.");
  });

  it("come before an agent's", async () => {
    const project = await addProject("both");
    await setInstructions("both", project.id, "Project rule.");
    const agent = await request(
      "/api/agents",
      "both",
      json("POST", { name: "A", instructions: "Agent rule." }),
    );
    const { id: agentId } = await agent.json<{ id: string }>();
    const created = await startChat("both", { projectId: project.id, agentId });
    const { id } = await created.json<Conversation>();
    const model = await spyOnModel(id);
    await ask(id, "both", "r1");
    expect(systemOf(model, 0)).toBe("Project rule.\n\nAgent rule.");
  });
});

describe("deleting a project", () => {
  it("moves its chats out by default, and clears its store", async () => {
    const project = await addProject("tidy");
    await setInstructions("tidy", project.id, "Gone soon.");
    const id = await chatIn("tidy", project.id);
    const response = await request(`/api/projects/${project.id}`, "tidy", { method: "DELETE" });
    expect(response.status).toBe(204);

    expect((await request(`/api/projects/${project.id}`, "tidy")).status).toBe(404);
    expect(await (await request(`/api/conversations/${id}`, "tidy")).json()).toMatchObject({
      projectId: null,
    });
    expect(await hasData(project.id)).toBe(false);
    const row = await env.DB.prepare("SELECT 1 FROM projects WHERE id = ?")
      .bind(project.id)
      .first();
    expect(row).toBeNull();
  });

  it("can delete its chats with it, and leaves other chats alone", async () => {
    const project = await addProject("purge");
    const inside = await chatIn("purge", project.id);
    const outside = (await (await startChat("purge", {})).json<Conversation>()).id;
    const response = await request(`/api/projects/${project.id}?chats=delete`, "purge", {
      method: "DELETE",
    });
    expect(response.status).toBe(204);
    expect((await request(`/api/conversations/${inside}`, "purge")).status).toBe(404);
    expect((await request(`/api/conversations/${outside}`, "purge")).status).toBe(200);
    await vi.waitFor(async () => {
      const row = await env.DB.prepare("SELECT 1 FROM conversations WHERE id = ?")
        .bind(inside)
        .first();
      expect(row).toBeNull();
    });
  });

  it("is safe to repeat, and the scheduled job finishes one that was interrupted", async () => {
    const project = await addProject("retry");
    await setInstructions("retry", project.id, "Left behind.");
    await env.DB.prepare("UPDATE projects SET deleted_at = ? WHERE id = ?")
      .bind(Date.now() - 120_000, project.id)
      .run();
    expect((await request(`/api/projects/${project.id}`, "retry")).status).toBe(404);
    expect(await retryProjectDeletes(db, env)).toEqual({ finished: 1, failed: 0 });
    expect(await hasData(project.id)).toBe(false);
    await finishProjectDelete(db, env, project.id);
    expect(await retryProjectDeletes(db, env)).toEqual({ finished: 0, failed: 0 });
  });

  it("refuses a late write of instructions, so nothing outlives the project", async () => {
    const project = await addProject("late");
    await runInDurableObject(store(project.id), (instance) => instance.clear());
    // The D1 row is still there, as when an edit passed its owner check just before the delete.
    expect((await setInstructions("late", project.id, "Too late.")).status).toBe(404);
    expect(await hasData(project.id)).toBe(false);
  });
});

describe("the account", () => {
  it("exports its projects with their instructions, and deleting it clears them", async () => {
    const project = await addProject("leaver");
    await setInstructions("leaver", project.id, "Mine to take.");
    await addProject("stayer");
    const exported = await (await request("/api/account/export", "leaver")).json<{
      projects: { id: string; instructions: string }[];
    }>();
    expect(exported.projects).toMatchObject([{ id: project.id, instructions: "Mine to take." }]);

    const response = await request("/api/account", "leaver", {
      method: "DELETE",
      body: JSON.stringify({ email: "leaver@example.test" }),
    });
    expect(response.status).toBe(204);
    await vi.waitFor(async () => {
      const row = await env.DB.prepare("SELECT 1 FROM projects WHERE user_id = 'leaver'").first();
      expect(row).toBeNull();
    });
    expect(await hasData(project.id)).toBe(false);
    expect(await (await request("/api/projects", "stayer")).json()).toMatchObject({
      projects: [{ name: "Thesis" }],
    });
  });
});
