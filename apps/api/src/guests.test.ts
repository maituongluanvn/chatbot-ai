import { schema } from "@chatbot-ai/db/schema";
import { GUEST_LIMIT, NEEDS_ACCOUNT } from "@chatbot-ai/shared/schemas";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addressKey,
  GUESTS_PER_ADDRESS_A_DAY,
  mayStartGuest,
  moveGuest,
  removeIdleGuests,
} from "./guests";
import worker from "./index";
import { getMockModel } from "./models";
import { callAdmin, resetModels } from "./test-admin";
import {
  createConversation,
  env,
  fetchWorker,
  ORIGIN,
  openTab,
  request,
  signIn,
  withAgent,
} from "./test-chat";
import { reserveUsage, settleUsage } from "./usage";

const db = drizzle(env.DB, { schema });
const github = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" };

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

/** What the chat app sends when someone without a session opens it. */
const startGuest = (ip = "203.0.113.7") =>
  fetchWorker("/api/auth/sign-in/anonymous", {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", "cf-connecting-ip": ip },
    body: "{}",
  });

/** A user of the dev sessions, marked as a guest. */
async function makeGuest(userId: string) {
  await signIn(userId);
  await env.DB.prepare("UPDATE user SET is_anonymous = 1 WHERE id = ?").bind(userId).run();
}

const userRow = (id: string) => env.DB.prepare("SELECT * FROM user WHERE id = ?").bind(id).first();
const ownerOf = async (conversationId: string) =>
  (
    await env.DB.prepare("SELECT user_id FROM conversations WHERE id = ?")
      .bind(conversationId)
      .first<{ user_id: string }>()
  )?.user_id;

beforeEach(resetModels);
afterEach(() => vi.restoreAllMocks());

describe("starting as a guest", () => {
  it("gives a session that can make a chat, without any sign-in", async () => {
    const started = await startGuest();
    expect(started.status).toBe(200);
    const headers = { Cookie: cookieOf(started), Origin: ORIGIN };
    const session = await fetchWorker("/api/auth/get-session", { headers });
    const { user } = await session.json<{ user: { id: string; isAnonymous: boolean } }>();
    expect(user.isAnonymous).toBe(true);
    const created = await fetchWorker("/api/conversations", {
      method: "POST",
      headers,
      body: "{}",
    });
    expect(created.status).toBe(201);
    expect(await ownerOf((await created.json<{ id: string }>()).id)).toBe(user.id);
  });

  it("stops new guests from one address after a few a day, but not from another", async () => {
    for (let index = 0; index < GUESTS_PER_ADDRESS_A_DAY; index += 1) {
      expect((await startGuest("198.51.100.1")).status).toBe(200);
    }
    const refused = await startGuest("198.51.100.1");
    expect(refused.status).toBe(429);
    expect(refused.headers.getSetCookie()).toEqual([]);
    expect((await startGuest("198.51.100.2")).status).toBe(200);
  });

  it("does not count this machine on a local Worker, but does on a deployed one", async () => {
    for (let index = 0; index <= GUESTS_PER_ADDRESS_A_DAY; index += 1) {
      expect(await mayStartGuest(env, "127.0.0.1")).toBe(true);
    }
    const deployed = { DB: env.DB, ENVIRONMENT: "production" };
    for (let index = 0; index < GUESTS_PER_ADDRESS_A_DAY; index += 1) {
      expect(await mayStartGuest(deployed, "127.0.0.1")).toBe(true);
    }
    expect(await mayStartGuest(deployed, "127.0.0.1")).toBe(false);
    expect(await mayStartGuest(deployed, undefined)).toBe(true);
  });

  it("counts a whole IPv6 network as one address", async () => {
    expect(addressKey("2001:db8:aa:bb:1:2:3:4")).toBe("2001:db8:aa:bb::/64");
    expect(addressKey("2001:0db8:00aa:00bb::9")).toBe("2001:db8:aa:bb::/64");
    expect(addressKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    for (let index = 0; index < GUESTS_PER_ADDRESS_A_DAY; index += 1) {
      expect((await startGuest(`2001:db8:1:2::${index + 1}`)).status).toBe(200);
    }
    expect((await startGuest("2001:db8:1:2:ffff::1")).status).toBe(429);
    expect((await startGuest("2001:db8:1:3::1")).status).toBe(200);
  });

  it("is not possible when an admin set the guests' messages to 0", async () => {
    await callAdmin("/settings", "PATCH", { guestMessages: 0 });
    expect((await startGuest()).status).toBe(404);
    const options = await (await fetchWorker("/api/sign-in-options")).json();
    expect(options).toMatchObject({ guestMessages: 0 });
  });
});

describe("what a guest may do", () => {
  beforeEach(() => makeGuest("guest-1"));

  it("refuses all but chats with an answer that says to sign in", async () => {
    const chat = await createConversation("guest-1");
    const json = { method: "POST", body: JSON.stringify({ name: "x" }) };
    for (const [path, init] of [
      [`/api/conversations/${chat}/files?name=a.txt`, { method: "POST", body: "hello" }],
      ["/api/agents", json],
      ["/api/projects", json],
      ["/api/account/export", {}],
      ["/api/account", { method: "DELETE", body: JSON.stringify({ email: "x" }) }],
    ] as const) {
      const response = await request(path, "guest-1", init);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toEqual({ error: NEEDS_ACCOUNT });
    }
    expect(await userRow("guest-1")).not.toBeNull();
  });

  it("shows empty lists of agents and projects, and lets them chat", async () => {
    expect(await (await request("/api/agents", "guest-1")).json()).toEqual({ agents: [] });
    expect(await (await request("/api/projects", "guest-1")).json()).toEqual({ projects: [] });
    expect((await request("/api/models", "guest-1")).status).toBe(200);
    expect((await request("/api/conversations", "guest-1")).status).toBe(200);
  });

  it("still lets a user with an account do all of it", async () => {
    const response = await request("/api/agents", "alice", {
      method: "POST",
      body: JSON.stringify({ name: "Helper" }),
    });
    expect(response.status).toBe(201);
    expect((await request("/api/account/export", "alice")).status).toBe(200);
  });
});

describe("the guest's limit", () => {
  const reserve = (conversationId: string, requestId: string, guestMessages = 2, now?: number) =>
    reserveUsage(
      env,
      {
        requestId,
        conversationId,
        modelId: "gpt-oss-120b",
        tokens: { input: 10, output: 10 },
        costMicros: 1,
      },
      {
        userDailyMessages: 1000,
        userDailyTokens: 1_000_000,
        siteDailyCostUsd: 100,
        guestMessages,
      },
      now,
    );
  const settle = (requestId: string) =>
    settleUsage(env, {
      requestId,
      modelId: "gpt-oss-120b",
      status: "completed",
      isFallback: false,
      tokens: { input: 1, output: 1 },
      costMicros: 1,
      latencyMs: 1,
    });

  it("counts every message, finished or running, and does not start again the next day", async () => {
    await makeGuest("guest-2");
    const [first, second] = [
      await createConversation("guest-2"),
      await createConversation("guest-2"),
    ];
    const day = Date.UTC(2026, 0, 1, 12);
    expect(await reserve(first, "a", 2, day)).toBe("reserved");
    await settle("a");
    // Another chat of the same guest shares the count.
    expect(await reserve(second, "b", 2, day)).toBe("reserved");
    expect(await reserve(second, "c", 2, day)).toBe("guest-limit");
    await settle("b");
    expect(await reserve(first, "d", 2, day + 2 * 24 * 60 * 60 * 1000)).toBe("guest-limit");
  });

  it("lets ten parallel messages of a guest take only what is left", async () => {
    await makeGuest("guest-3");
    const ids = await Promise.all(Array.from({ length: 10 }, () => createConversation("guest-3")));
    const results = await Promise.all(ids.map((id) => reserve(id, `${id}:r`, 3)));
    expect(results.filter((result) => result === "reserved")).toHaveLength(3);
    expect(results.filter((result) => result === "guest-limit")).toHaveLength(7);
  });

  it("does not apply to a user with an account", async () => {
    const id = await createConversation("alice");
    for (const requestId of ["a", "b", "c"]) {
      expect(await reserve(id, requestId, 1)).toBe("reserved");
    }
  });

  it("never calls the model past the limit, and tells the guest to sign in", async () => {
    await makeGuest("guest-4");
    await callAdmin("/settings", "PATCH", { guestMessages: 1 });
    const id = await createConversation("guest-4");
    const createModel = vi.fn((_env: unknown, model: { providerModelId: string }) =>
      getMockModel(model.providerModelId),
    );
    await withAgent(id, (agent) => {
      agent.createModel = createModel as unknown as typeof agent.createModel;
    });
    const tab = await openTab(id, "guest-4");
    tab.send("r1", "Hello");
    expect((await tab.waitForEnd("r1")).error).not.toBe(true);
    await vi.waitFor(async () => {
      const row = await env.DB.prepare("SELECT status FROM usage_events WHERE request_id = ?")
        .bind(`${id}:r1`)
        .first<{ status: string }>();
      expect(row?.status).toBe("completed");
      // The first answer also asks a model for a title, after the answer has ended.
      const chat = await env.DB.prepare("SELECT title FROM conversations WHERE id = ?")
        .bind(id)
        .first<{ title: string | null }>();
      expect(chat?.title).toBe("Mock title");
    });
    createModel.mockClear();
    tab.send("r2", "Again");
    const refused = await tab.waitForEnd("r2");
    expect(refused).toMatchObject({ error: true, body: GUEST_LIMIT });
    expect(createModel).not.toHaveBeenCalled();
    tab.close();
  });
});

describe("a guest who signs in", () => {
  it("brings their chats, files and usage into the account, and the guest is gone", async () => {
    await makeGuest("guest-5");
    const chat = await createConversation("guest-5");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO files (id, user_id, conversation_id, r2_key, name, mime, size, status, created_at)
         VALUES ('f0000000-0000-4000-8000-000000000001', 'guest-5', ?, 'k', 'a.txt', 'text/plain',
           1, 'sent', 1)`,
      ).bind(chat),
      env.DB.prepare(
        `INSERT INTO usage_daily (day, user_id, model_id, messages, failures, tokens, cost_micros)
         VALUES ('2026-01-01', 'guest-5', 'gpt-oss-120b', 3, 0, 30, 3),
                ('2026-01-01', 'bob', 'gpt-oss-120b', 1, 0, 10, 1)`,
      ),
    ]);
    await signIn("bob");
    await moveGuest(env, "guest-5", "bob");

    expect(await ownerOf(chat)).toBe("bob");
    expect((await request(`/api/conversations/${chat}`, "bob")).status).toBe(200);
    const file = await db.select().from(schema.files);
    expect(file.map(({ userId }) => userId)).toEqual(["bob"]);
    expect(await db.select().from(schema.usageDaily)).toMatchObject([
      { userId: "bob", messages: 4, tokens: 40 },
    ]);
    expect(await userRow("guest-5")).toBeNull();
    const sessions = await env.DB.prepare("SELECT 1 FROM session WHERE user_id = 'guest-5'").all();
    expect(sessions.results).toEqual([]);
  });

  it("does so through a real sign-in with GitHub", async () => {
    await callAdmin("/settings", "PATCH", { allowsSignUps: true });
    const started = await startGuest();
    const guestCookie = cookieOf(started);
    const guestId = (await started.json<{ user: { id: string } }>()).user.id;
    const created = await fetchWorker("/api/conversations", {
      method: "POST",
      headers: { Cookie: guestCookie, Origin: ORIGIN },
      body: "{}",
    });
    const chat = (await created.json<{ id: string }>()).id;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("access_token")) {
        return Response.json({ access_token: "t", token_type: "bearer", scope: "user:email" });
      }
      if (url.endsWith("/user/emails")) {
        return Response.json([{ email: "linked@example.test", primary: true, verified: true }]);
      }
      if (url.endsWith("/user")) {
        return Response.json({ id: 88, login: "l", name: "L", email: "linked@example.test" });
      }
      throw new Error(`Unexpected request to ${url}`);
    });
    const workerEnv = { ...env, ...github };
    const context = { waitUntil: () => {} } as unknown as ExecutionContext;
    const social = await worker.fetch(
      new Request(`${ORIGIN}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: guestCookie },
        body: JSON.stringify({ provider: "github", callbackURL: "/" }),
      }),
      workerEnv,
      context,
    );
    const state = new URL((await social.json<{ url: string }>()).url).searchParams.get("state");
    const callback = await worker.fetch(
      new Request(`${ORIGIN}/api/auth/callback/github?code=c&state=${state}`, {
        headers: { Cookie: `${guestCookie}; ${cookieOf(social)}` },
      }),
      workerEnv,
      context,
    );
    expect(callback.status).toBe(302);

    const account = await env.DB.prepare(
      "SELECT id, is_anonymous FROM user WHERE email = 'linked@example.test'",
    ).first<{ id: string; is_anonymous: number }>();
    expect(account?.is_anonymous).toBe(0);
    expect(await ownerOf(chat)).toBe(account?.id);
    expect(await userRow(guestId)).toBeNull();
  });
});

describe("guests who never come back", () => {
  it("are removed with their chats once every session has ended", async () => {
    await makeGuest("guest-old");
    await makeGuest("guest-new");
    await signIn("left-long-ago");
    const [oldChat, newChat] = [
      await createConversation("guest-old"),
      await createConversation("guest-new"),
    ];
    await env.DB.prepare(
      "UPDATE session SET expires_at = 1 WHERE user_id IN ('guest-old', 'left-long-ago')",
    ).run();

    expect(await removeIdleGuests(db, env)).toEqual({ count: 1 });
    expect(await userRow("guest-old")).toBeNull();
    expect(await ownerOf(oldChat)).toBeUndefined();
    expect(await userRow("guest-new")).not.toBeNull();
    expect(await ownerOf(newChat)).toBe("guest-new");
    // Someone with an account keeps everything, even with no session.
    expect(await userRow("left-long-ago")).not.toBeNull();
  });
});
