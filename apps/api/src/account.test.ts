import { runInDurableObject } from "cloudflare:test";
import { schema } from "@chatbot-ai/db/schema";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createConversation as createRow } from "./conversations";
import worker from "./index";
import { resetModels } from "./test-admin";
import { createConversation, env, fetchWorker, openTab, request, signIn } from "./test-chat";
import { settleUsage } from "./usage";

const db = drizzle(env.DB, { schema });

const remove = (userId: string, email: string) =>
  request("/api/account", userId, { method: "DELETE", body: JSON.stringify({ email }) });

const upload = async (userId: string, id: string) => {
  const response = await request(`/api/conversations/${id}/files?name=note.txt`, userId, {
    method: "POST",
    body: "some text",
  });
  return (await response.json<{ id: string }>()).id;
};

const addAgent = (userId: string, instructions: string) =>
  request("/api/agents", userId, {
    method: "POST",
    body: JSON.stringify({ name: "Helper", instructions }),
  });

const talk = async (userId: string, text: string) => {
  const id = await createConversation(userId);
  const tab = await openTab(id, userId);
  tab.send("r1", text);
  await tab.waitForEnd("r1");
  await vi.waitFor(async () => {
    const row = await env.DB.prepare("SELECT status FROM usage_events WHERE request_id = ?")
      .bind(`${id}:r1:title`)
      .first();
    expect(row).not.toBeNull();
  });
  return id;
};

/** Every row in every table that still holds this user's ID. */
const rowsOf = async (userId: string) => {
  const tables = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\'",
  ).all<{ name: string }>();
  const found: string[] = [];
  for (const { name } of tables.results) {
    const { results } = await env.DB.prepare(`SELECT * FROM "${name}"`).all();
    if (JSON.stringify(results).includes(userId)) found.push(name);
  }
  return found;
};

/** Looks in the storage of the conversation's agent, not in its memory. */
const isStored = (id: string, text: string) =>
  runInDurableObject(env.ChatAgent.get(env.ChatAgent.idFromName(id)), (_agent, { storage }) =>
    storage.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf\\_KV%' ESCAPE '\\'",
      )
      .toArray()
      .some(({ name }) =>
        JSON.stringify(storage.sql.exec(`SELECT * FROM "${name}"`).toArray()).includes(text),
      ),
  );

beforeEach(resetModels);

describe("the export", () => {
  it("holds the user's own messages, files and usage, and nobody else's", async () => {
    const ids = [await talk("exporter", "my first"), await talk("exporter", "my second")];
    await upload("exporter", ids[0]);
    await addAgent("exporter", "Talk like me");
    await talk("neighbour", "not yours");
    await addAgent("neighbour", "not yours either");

    const response = await request("/api/account/export", "exporter");
    expect(response.headers.get("Content-Disposition")).toContain("attachment");
    const text = await response.text();
    expect(text).not.toContain("not yours");
    expect(text).not.toContain("neighbour");
    const data = JSON.parse(text);
    expect(data.profile.email).toBe("exporter@example.test");
    expect(data.files).toMatchObject([{ name: "note.txt", conversationId: ids[0] }]);
    expect(data.usage[0].messages).toBe(2);
    expect(data.agents).toMatchObject([{ name: "Helper", instructions: "Talk like me" }]);
    expect(data.conversations.map((chat: { id: string }) => chat.id).sort()).toEqual(ids.sort());
    const spoken = JSON.stringify(data.conversations);
    for (const words of ["my first", "my second", "Mock response to: my first"]) {
      expect(spoken).toContain(words);
    }
  });

  it("works without any chat, needs a session, and is limited", async () => {
    const empty = await request("/api/account/export", "newcomer");
    expect((await empty.json<{ conversations: unknown[] }>()).conversations).toEqual([]);
    expect((await fetchWorker("/api/account/export")).status).toBe(401);
    for (let count = 0; count < 4; count += 1) {
      await (await request("/api/account/export", "newcomer")).text();
    }
    expect((await request("/api/account/export", "newcomer")).status).toBe(429);
  });
});

describe("deleting an account", () => {
  it("removes the user, chats, messages, files and usage links, but no one else's", async () => {
    const id = await talk("leaver", "forget me");
    const fileId = await upload("leaver", id);
    expect((await addAgent("leaver", "forget my agent")).status).toBe(201);
    const other = await talk("stayer", "keep me");
    await env.DB.prepare("INSERT INTO user_quotas VALUES ('leaver', 50, NULL)").run();
    const { results: before } = await env.DB.prepare(
      "SELECT SUM(messages) m, SUM(cost_micros) c FROM usage_daily",
    ).all();

    expect((await remove("leaver", "Leaver@example.test ")).status).toBe(204);

    await vi.waitFor(async () => expect(await rowsOf("leaver")).toEqual([]), 4000);
    expect(await rowsOf(id)).toEqual([]);
    expect((await env.BUCKET.list()).objects.filter(({ key }) => key.includes(fileId))).toEqual([]);
    expect(await isStored(id, "forget me")).toBe(false);

    expect(await rowsOf("stayer")).toContain("user");
    expect(await isStored(other, "keep me")).toBe(true);
    const { results: after } = await env.DB.prepare(
      "SELECT SUM(messages) m, SUM(cost_micros) c FROM usage_daily",
    ).all();
    expect(after).toEqual(before);
  });

  it("needs the address of the account, a session and the right origin", async () => {
    await createConversation("careful");
    expect((await remove("careful", "stayer@example.test")).status).toBe(400);
    expect((await remove("careful", "")).status).toBe(400);
    const body = JSON.stringify({ email: "careful@example.test" });
    const headers = { Origin: "http://localhost:5173" };
    expect((await fetchWorker("/api/account", { method: "DELETE", body, headers })).status).toBe(
      401,
    );
    const foreign = await request("/api/account", "careful", {
      method: "DELETE",
      body,
      headers: { Origin: "https://evil.example" },
    });
    expect(foreign.status).toBe(403);
    expect(await rowsOf("careful")).toContain("user");
  });

  it("counts an answer that ends after the account is gone, without the user", async () => {
    const id = await createConversation("quick");
    await env.DB.prepare(
      `INSERT INTO usage_events (request_id, kind, user_id, conversation_id, model_id, day, status,
         input_tokens, output_tokens, cost_micros, created_at, expires_at)
       VALUES ('late', 'chat', 'quick', ?, 'm', '2026-01-01', 'reserved', 1, 1, 1, 1, 1)`,
    )
      .bind(id)
      .run();
    await remove("quick", "quick@example.test");
    await settleUsage(env, {
      requestId: "late",
      modelId: "m",
      status: "completed",
      isFallback: false,
      tokens: { input: 1, output: 1 },
      costMicros: 5,
      latencyMs: 1,
    });
    await vi.waitFor(async () => expect(await rowsOf("quick")).toEqual([]), 4000);
    // A request that was already on its way must not leave a chat behind.
    expect(await createRow(db, "quick")).toBeNull();
  });
});

it("the daily job removes sessions that have ended, and no others", async () => {
  await request("/api/models", "old-session");
  await env.DB.prepare("UPDATE session SET expires_at = 1 WHERE user_id = 'old-session'").run();
  await request("/api/models", "live-session");
  await worker.scheduled({ cron: "17 3 * * *" } as ScheduledController, env);
  const { results } = await env.DB.prepare(
    "SELECT user_id FROM session WHERE user_id IN ('old-session', 'live-session')",
  ).all();
  expect(results).toEqual([{ user_id: "live-session" }]);
  const { results: events } = await env.DB.prepare("SELECT DISTINCT event FROM server_logs").all<{
    event: string;
  }>();
  expect(events.map(({ event }) => event)).toContain("usage.cleaned");
  expect(events.map(({ event }) => event)).toContain("logs.cleaned");
});

describe("deleting an account that an admin made", () => {
  it("is confirmed with the username, not with the made-up address", async () => {
    await signIn("made");
    await env.DB.prepare(
      "UPDATE user SET username = 'made.one', email = 'made.one@account.invalid' WHERE id = 'made'",
    ).run();
    expect((await remove("made", "made.one@account.invalid")).status).toBe(400);
    expect((await remove("made", " Made.One ")).status).toBeLessThan(300);
    const left = await env.DB.prepare("SELECT id FROM user WHERE id = 'made'").first();
    expect(left).toBeNull();
  });
});
