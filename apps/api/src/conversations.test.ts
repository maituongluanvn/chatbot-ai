import { runInDurableObject } from "cloudflare:test";
import { schema } from "@chatbot-ai/db/schema";
import type { Conversation, ConversationPage } from "@chatbot-ai/shared/schemas";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it, vi } from "vitest";
import { finishDelete, retryDeletes } from "./conversations";
import { createConversation, env, openTab, request, savedMessages, withAgent } from "./test-chat";
import type { Env } from "./types";

const db = drizzle(env.DB, { schema });

const list = async (userId: string, query = ""): Promise<ConversationPage> =>
  (await request(`/api/conversations${query}`, userId)).json();

const rename = (id: string, userId: string, title: unknown) =>
  request(`/api/conversations/${id}`, userId, {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });

const pickModel = (id: string, userId: string, modelId: string | null) =>
  request(`/api/conversations/${id}`, userId, {
    method: "PATCH",
    body: JSON.stringify({ modelId }),
  });

const remove = (id: string, userId: string) =>
  request(`/api/conversations/${id}`, userId, { method: "DELETE" });

const findRow = (id: string) =>
  env.DB.prepare("SELECT * FROM conversations WHERE id = ?").bind(id).first();

const ask = async (id: string, userId = "alice") => {
  const tab = await openTab(id, userId);
  tab.send("r1", "Hello");
  await tab.waitForEnd("r1");
  await vi.waitFor(async () => expect(await savedMessages(id, userId)).toHaveLength(2));
  return tab;
};

/** Looks for the question in the agent's own tables, whatever D1 or its memory says. */
const hasStoredText = (id: string): Promise<boolean> =>
  readStoredText(id).catch((error: Error) => {
    // A deleted agent stops itself a moment later, which can cut this off. Read its successor.
    if (error.message !== "destroyed") throw error;
    return readStoredText(id);
  });

const readStoredText = (id: string) =>
  runInDurableObject(env.ChatAgent.get(env.ChatAgent.idFromName(id)), (_agent, { storage }) =>
    storage.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf\\_KV%' ESCAPE '\\'",
      )
      .toArray()
      .some(({ name }) =>
        JSON.stringify(storage.sql.exec(`SELECT * FROM "${name}"`).toArray()).includes("Hello"),
      ),
  );

describe("another user's conversation", () => {
  it("is a 404 over HTTP and WebSocket, and on rename and delete", async () => {
    const id = await createConversation("alice");
    const attempts = [
      await request(`/agents/chat-agent/${id}/get-messages`, "bob"),
      await request(`/agents/chat-agent/${id}`, "bob", { headers: { Upgrade: "websocket" } }),
      await request(`/api/conversations/${id}`, "bob"),
      await rename(id, "bob", "Mine now"),
      await pickModel(id, "bob", "gpt-oss-120b"),
      await remove(id, "bob"),
    ];
    for (const response of attempts) {
      expect(response.status).toBe(404);
      expect(response.webSocket).toBeNull();
    }
    expect(await findRow(id)).toMatchObject({
      user_id: "alice",
      title: null,
      model_id: null,
      deleted_at: null,
    });
    expect((await list("bob")).conversations).toEqual([]);
  });

  it("looks the same as one that does not exist", async () => {
    const id = crypto.randomUUID();
    const attempts = [
      await request(`/agents/chat-agent/${id}/get-messages`, "alice"),
      await request(`/agents/chat-agent/${id}`, "alice", { headers: { Upgrade: "websocket" } }),
      await request(`/api/conversations/${id}`, "alice"),
      await rename(id, "alice", "Title"),
      await remove(id, "alice"),
    ];
    for (const response of attempts) expect(response.status).toBe(404);
  });
});

describe("the conversation list", () => {
  it("pages through every conversation once, newest first, even at equal times", async () => {
    const ids: string[] = [];
    for (let count = 0; count < 5; count += 1) ids.push(await createConversation("pager"));
    await env.DB.prepare(
      "UPDATE conversations SET updated_at = 5000 WHERE user_id = 'pager'",
    ).run();
    await env.DB.prepare("UPDATE conversations SET updated_at = 9000 WHERE id = ?")
      .bind(ids[2])
      .run();

    const seen: Conversation[] = [];
    let page = await list("pager", "?limit=2");
    seen.push(...page.conversations);
    while (page.nextCursor) {
      page = await list("pager", `?limit=2&cursor=${page.nextCursor}`);
      seen.push(...page.conversations);
    }
    expect(seen[0].id).toBe(ids[2]);
    expect(seen).toHaveLength(5);
    expect(new Set(seen.map(({ id }) => id))).toEqual(new Set(ids));
  });

  it("refuses a bad cursor or limit", async () => {
    for (const query of ["?cursor=1", "?cursor=1_x' OR 1=1", "?limit=0", "?limit=1000"]) {
      expect((await request(`/api/conversations${query}`, "alice")).status).toBe(400);
    }
  });

  it("refuses fields that only the server decides", async () => {
    for (const body of [{ userId: "bob" }, { modelId: "x" }, { id: crypto.randomUUID() }]) {
      const init = { method: "POST", body: JSON.stringify(body) };
      expect((await request("/api/conversations", "alice", init)).status).toBe(400);
    }
  });

  it("renames for the owner, and refuses an empty or very long title", async () => {
    const id = await createConversation("alice");
    const response = await rename(id, "alice", "  Trip plans  ");
    expect(await response.json()).toMatchObject({ id, title: "Trip plans" });
    for (const title of ["", "   ", "x".repeat(101), 5, null]) {
      expect((await rename(id, "alice", title)).status).toBe(400);
    }
    expect(await findRow(id)).toMatchObject({ title: "Trip plans" });
  });
});

describe("a banned user", () => {
  const ban = (userId: string, expires: number | null) =>
    env.DB.prepare("UPDATE user SET banned = 1, ban_expires = ? WHERE id = ?")
      .bind(expires, userId)
      .run();

  it("cannot start a turn on a socket that is already open", async () => {
    const id = await createConversation("banned");
    const tab = await openTab(id, "banned");
    const doStream = vi.fn();
    await withAgent(id, (agent) => {
      agent.createModel = () => new MockLanguageModelV4({ doStream });
    });
    await ban("banned", null);

    tab.send("r1", "Hello");
    const end = await tab.waitForEnd("r1");
    expect(end).toMatchObject({ error: true });
    expect(JSON.stringify(tab.frames)).toContain("no longer available");
    expect(doStream).not.toHaveBeenCalled();
  });

  it("is refused on every route until the ban ends", async () => {
    const id = await createConversation("paused");
    await ban("paused", Date.now() + 60_000);
    expect((await request("/api/conversations", "paused")).status).toBe(403);
    expect((await request(`/agents/chat-agent/${id}/get-messages`, "paused")).status).toBe(403);
    const upgrade = { headers: { Upgrade: "websocket" } };
    expect((await request(`/agents/chat-agent/${id}`, "paused", upgrade)).status).toBe(403);

    await ban("paused", Date.now() - 1);
    expect((await request("/api/conversations", "paused")).status).toBe(200);
    await ask(id, "paused");
  });
});

describe("deleting a conversation", () => {
  it("removes its row and its messages, and closes its sockets", async () => {
    const id = await createConversation("alice");
    await ask(id);
    expect(await hasStoredText(id)).toBe(true);

    expect((await remove(id, "alice")).status).toBe(204);
    expect(await findRow(id)).toBeNull();
    expect(await hasStoredText(id)).toBe(false);
    expect((await request(`/agents/chat-agent/${id}/get-messages`, "alice")).status).toBe(404);
    expect((await remove(id, "alice")).status).toBe(404);
  });

  it("finishes an interrupted delete on a later run, and hides it until then", async () => {
    const id = await createConversation("alice");
    const kept = await createConversation("alice");
    await ask(id);

    const broken = {
      ...env,
      ChatAgent: {
        idFromName: () => {
          throw new Error("unavailable");
        },
      },
    } as unknown as Env;
    const deletedAt = Date.now();
    await env.DB.prepare("UPDATE conversations SET deleted_at = ? WHERE id = ?")
      .bind(deletedAt, id)
      .run();
    await expect(finishDelete(db, broken, id)).rejects.toThrow();
    expect(await findRow(id)).not.toBeNull();
    expect((await list("alice")).conversations.map((item) => item.id)).not.toContain(id);
    expect((await request(`/agents/chat-agent/${id}/get-messages`, "alice")).status).toBe(404);
    expect((await rename(id, "alice", "Back")).status).toBe(404);

    // Too early: the request that started it may still be running.
    expect(await retryDeletes(db, env, deletedAt)).toEqual({ finished: 0, failed: 0 });

    const later = deletedAt + 120_000;
    expect(await retryDeletes(db, broken, later)).toEqual({ finished: 0, failed: 1 });
    expect(await retryDeletes(db, env, later)).toEqual({ finished: 1, failed: 0 });
    expect(await findRow(id)).toBeNull();
    expect(await hasStoredText(id)).toBe(false);
    expect(await findRow(kept)).not.toBeNull();
  });

  it("is done when the agent stops before it can reply, but only if its messages are gone", async () => {
    /** Replaces the agent's own shutdown, then deletes the conversation. */
    const removeWith = async (clears: boolean) => {
      const id = await createConversation("alice");
      await ask(id);
      await runInDurableObject(env.ChatAgent.get(env.ChatAgent.idFromName(id)), (agent, ctx) => {
        agent.destroy = async () => {
          if (clears) {
            await ctx.storage.deleteAll();
            await ctx.storage.sync();
          }
          ctx.abort("destroyed");
        };
      });
      expect((await remove(id, "alice")).status).toBe(204);
      return id;
    };

    expect(await findRow(await removeWith(true))).toBeNull();

    const unfinished = await removeWith(false);
    expect(await findRow(unfinished)).toMatchObject({ deleted_at: expect.any(Number) });
    expect(await hasStoredText(unfinished)).toBe(true);
    await retryDeletes(db, env, Date.now() + 120_000);
    expect(await findRow(unfinished)).toBeNull();
    expect(await hasStoredText(unfinished)).toBe(false);
  });

  it("leaves nothing behind when an answer is still being written", async () => {
    const id = await createConversation("alice");
    const tab = await openTab(id);
    tab.send("r1", `Hello ${"again ".repeat(100)}`);
    await tab.waitFor((frame) => frame.body?.includes("again") === true);

    expect((await remove(id, "alice")).status).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await hasStoredText(id)).toBe(false);
  });
});

describe("the model of a conversation", () => {
  it("can be an enabled model or the default", async () => {
    const id = await createConversation("alice");
    const picked = await pickModel(id, "alice", "gpt-oss-120b");
    expect(await picked.json()).toMatchObject({ id, modelId: "gpt-oss-120b" });
    expect(await (await request(`/api/conversations/${id}`, "alice")).json()).toMatchObject({
      id,
      modelId: "gpt-oss-120b",
    });
    expect(await (await pickModel(id, "alice", null)).json()).toMatchObject({ modelId: null });
  });

  it("cannot be a disabled or unknown model, or a provider's ID", async () => {
    const id = await createConversation("alice");
    for (const modelId of ["glm-5.3", "nope", "@cf/openai/gpt-oss-120b"]) {
      expect((await pickModel(id, "alice", modelId)).status).toBe(400);
    }
    expect(await findRow(id)).toMatchObject({ model_id: null });
  });

  it("is chosen from a list of enabled models only, without prices", async () => {
    expect(await (await request("/api/models", "alice")).json()).toEqual({
      models: [
        {
          id: "gpt-oss-120b",
          label: "GPT-OSS 120B",
          description: "General purpose",
          isDefault: true,
          supportsImages: false,
        },
      ],
      files: { maxFileMb: 10, maxFilesPerMessage: 5 },
    });
  });
});
