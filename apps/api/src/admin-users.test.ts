import { schema } from "@chatbot-ai/db/schema";
import type {
  AdminUser,
  AdminUserPage,
  AdminUserPassword,
  UsageReport,
} from "@chatbot-ai/shared/admin";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminApp } from "./admin-api";
import { updateSettings } from "./admin-models";
import { createAdminSession, LOCAL_ADMIN_PASSWORD } from "./admin-session";
import { sendAlert } from "./alerts";
import { ADMIN_ORIGIN, callAdmin, resetModels, signInAs } from "./test-admin";
import {
  createConversation,
  env,
  fetchWorker,
  ORIGIN,
  openTab,
  request,
  signIn,
} from "./test-chat";
import { dayOf } from "./usage";

const db = drizzle(env.DB, { schema });
const users = async (query = "") =>
  (await callAdmin(`/users${query}`)).json<AdminUserPage>().then((page) => page.users);
const find = async (id: string) => (await users(`?search=${id}@`))[0] as AdminUser;
/** A dev-session user marked as an anonymous visitor (#57). */
const makeGuest = async (id: string) => {
  await signIn(id);
  await env.DB.prepare("UPDATE user SET is_anonymous = 1 WHERE id = ?").bind(id).run();
};
const change = (id: string, body: unknown) => callAdmin(`/users/${id}`, "PATCH", body);
const actions = async () =>
  (
    await env.DB.prepare("SELECT action FROM admin_audit ORDER BY id").all<{ action: string }>()
  ).results.map(({ action }) => action);

beforeEach(async () => {
  await resetModels();
  await env.DB.batch(["DELETE FROM session", "DELETE FROM user"].map((sql) => env.DB.prepare(sql)));
  for (const id of ["ann", "bea", "cat"]) await signIn(id);
});

describe("the list of users", () => {
  it("searches names and addresses, and goes on after the last one shown", async () => {
    expect((await users()).map(({ id }) => id)).toEqual(["ann", "bea", "cat"]);
    expect((await users("?search=BEA")).map(({ id }) => id)).toEqual(["bea"]);
    expect(await users("?search=%25")).toEqual([]);
    const first = await (await callAdmin("/users?limit=2")).json<AdminUserPage>();
    expect(first.nextAfter).toBe("bea");
    expect((await users("?limit=2&after=bea")).map(({ id }) => id)).toEqual(["cat"]);
  });
});

describe("banning", () => {
  it("ends the user's sessions and open chats, and no one else's", async () => {
    const id = await createConversation("ann");
    const tab = await openTab(id, "ann");
    expect((await change("ann", { isBanned: true })).status).toBe(200);
    expect(await find("ann")).toMatchObject({ isBanned: true, sessions: 0 });
    expect((await find("bea")).sessions).toBe(1);

    tab.send("r1", "Hello");
    expect((await tab.waitForEnd("r1")).error).toBe(true);
    expect((await request("/api/conversations", "ann")).status).toBe(403);

    await change("ann", { isBanned: false });
    expect((await request("/api/conversations", "ann")).status).toBe(200);
    expect(await actions()).toEqual(["user.ban", "user.unban"]);
  });
});

describe("guests", () => {
  beforeEach(async () => {
    for (const id of ["gil", "gus"]) await makeGuest(id);
  });

  it("lists only guests or only accounts, also across pages", async () => {
    expect((await users()).map(({ id }) => id)).toEqual(["ann", "bea", "cat", "gil", "gus"]);
    expect((await users("?kind=guests")).map(({ id }) => id)).toEqual(["gil", "gus"]);
    expect((await users("?kind=accounts")).map(({ id }) => id)).toEqual(["ann", "bea", "cat"]);
    expect((await users("?kind=all")).map(({ id }) => id)).toHaveLength(5);
    expect(await find("gil")).toMatchObject({ isGuest: true });
    expect(await find("ann")).toMatchObject({ isGuest: false });

    const page = await (await callAdmin("/users?kind=accounts&limit=2")).json<AdminUserPage>();
    expect(page.users.map(({ id }) => id)).toEqual(["ann", "bea"]);
    expect(page.nextAfter).toBe("bea");
    const rest = await (
      await callAdmin("/users?kind=accounts&limit=2&after=bea")
    ).json<AdminUserPage>();
    expect(rest.users.map(({ id }) => id)).toEqual(["cat"]);
    expect(rest.nextAfter).toBeNull();
  });

  it("never makes a guest an admin", async () => {
    const response = await change("gil", { role: "admin" });
    expect(response.status).toBe(409);
    expect((await response.json<{ error: string }>()).error).toBe("A guest cannot be an admin.");
    expect(await find("gil")).toMatchObject({ role: "user", isGuest: true });
    expect(await actions()).toEqual([]);
  });

  it("still makes an account an admin, and lets a guest search work", async () => {
    expect((await change("ann", { role: "admin" })).status).toBe(200);
    expect(await find("ann")).toMatchObject({ role: "admin", isGuest: false });
    expect(await actions()).toEqual(["user.role"]);
    expect((await users("?kind=guests&search=gil")).map(({ id }) => id)).toEqual(["gil"]);
  });
});

describe("the last admin", () => {
  it("cannot lose the role or be banned, until there is another", async () => {
    await change("ann", { role: "admin" });
    for (const body of [{ role: "user" }, { isBanned: true }]) {
      const response = await change("ann", body);
      expect(response.status).toBe(409);
      expect((await response.json<{ error: string }>()).error).toContain("last admin");
    }
    expect(await find("ann")).toMatchObject({ role: "admin", isBanned: false, sessions: 1 });
    expect(await actions()).toEqual(["user.role"]);

    await change("bea", { role: "admin" });
    expect((await change("ann", { role: "user" })).status).toBe(200);
  });

  it("does not count a banned admin as another, and survives two removals at once", async () => {
    await change("ann", { role: "admin" });
    await change("bea", { role: "admin" });
    const results = await Promise.all([
      change("ann", { role: "user" }),
      change("bea", { isBanned: true }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});

describe("limits and sessions", () => {
  it("sets a user's own limits and takes them away again", async () => {
    await change("ann", { dailyMessages: 5, dailyTokens: null });
    expect(await find("ann")).toMatchObject({ dailyMessages: 5, dailyTokens: null });
    await change("ann", { dailyMessages: null, dailyTokens: null });
    expect((await find("ann")).dailyMessages).toBeNull();
  });

  it("signs a user out, which also stops a chat that is open", async () => {
    const tab = await openTab(await createConversation("ann"), "ann");
    expect((await callAdmin("/users/ann/sessions", "DELETE")).status).toBe(200);
    tab.send("r1", "Hello");
    expect((await tab.waitForEnd("r1")).error).toBe(true);
  });

  it("refuses unknown users and values", async () => {
    expect((await change("nobody", { role: "admin" })).status).toBe(404);
    expect((await callAdmin("/users/nobody/sessions", "DELETE")).status).toBe(404);
    for (const body of [
      {},
      { role: "owner" },
      { role: "admin", isBanned: false },
      { dailyMessages: -1, dailyTokens: null },
      { dailyMessages: 1 },
      { email: "x@example.test" },
    ]) {
      expect((await change("ann", body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});

describe("the usage report", () => {
  it("adds up days, models and users, and shows days without usage", async () => {
    const today = dayOf(Date.now());
    const old = dayOf(Date.now() - 6 * 24 * 60 * 60 * 1000);
    const tooOld = dayOf(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const add = (day: string, user: string, model: string) =>
      env.DB.prepare("INSERT INTO usage_daily VALUES (?, ?, ?, 2, 1, 100, 500000)")
        .bind(day, user, model)
        .run();
    await add(today, "ann", "gpt-oss-120b");
    await add(today, "bea", "qwen3.8-27b");
    await add(old, "ann", "gpt-oss-120b");
    await add(old, "gone", "gpt-oss-120b");
    await add(tooOld, "ann", "gpt-oss-120b");

    const report = await (await callAdmin("/usage?days=7")).json<UsageReport>();
    expect(report.days).toHaveLength(7);
    expect(report.days[0]).toEqual({ day: old, messages: 4, failures: 2, tokens: 200, costUsd: 1 });
    expect(report.days[1].messages).toBe(0);
    expect(report.models.map(({ label, messages }) => [label, messages])).toEqual([
      ["GPT-OSS 120B", 6],
      ["Qwen 3.8 27B", 2],
    ]);
    expect(report.users.map(({ label, costUsd }) => [label, costUsd])).toEqual(
      expect.arrayContaining([
        ["ann", 1],
        ["bea", 0.5],
        ["Deleted user", 0.5],
      ]),
    );
    expect(report.otherUsers).toMatchObject({ count: 0, messages: 0 });
    expect(report.today).toEqual({ costUsd: 1, reservedUsd: 0, limitUsd: 2 });
    expect((await callAdmin("/usage?days=8")).status).toBe(400);
  });

  it("puts users outside the top ten together", async () => {
    await env.DB.batch(
      Array.from({ length: 12 }, (_, index) =>
        env.DB.prepare("INSERT INTO usage_daily VALUES (?, ?, 'm', 1, 0, 10, 100)").bind(
          dayOf(Date.now()),
          `user-${index}`,
        ),
      ),
    );
    const report = await (await callAdmin("/usage")).json<UsageReport>();
    expect(report.users).toHaveLength(10);
    expect(report.otherUsers).toMatchObject({ count: 2, messages: 2, tokens: 20 });
  });
});

describe("alerts", () => {
  const withFetch = async <T>(respond: () => Promise<Response>, run: () => Promise<T>) => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(respond);
    try {
      return { result: await run(), calls: fetch.mock.calls };
    } finally {
      fetch.mockRestore();
    }
  };
  const hook = { ALERT_WEBHOOK_URL: "https://hooks.example/secret" };

  it("go to the webhook, and a failure there does no harm", async () => {
    const sent = await withFetch(
      async () => new Response(null, { status: 204 }),
      () => sendAlert(hook, "Problem"),
    );
    expect(sent.result).toBe(true);
    expect(sent.calls[0][0]).toBe(hook.ALERT_WEBHOOK_URL);
    expect(JSON.parse(sent.calls[0][1]?.body as string)).toEqual({
      text: "Problem",
      content: "Problem",
    });
    const failed = await withFetch(
      () => Promise.reject(new Error("offline")),
      () => sendAlert(hook, "Problem"),
    );
    expect(failed.result).toBe(false);
    expect(await sendAlert({}, "Problem")).toBe(false);
  });

  it("can be tested from the admin site, which never shows the address", async () => {
    expect((await callAdmin("/alerts/test", "POST")).status).toBe(409);
    const headers = {
      Origin: ADMIN_ORIGIN,
      Cookie: `admin_session=${await createAdminSession(env, LOCAL_ADMIN_PASSWORD)}`,
    };
    const call = (path: string, method: string) =>
      adminApp.request(
        `${ADMIN_ORIGIN}/api/admin${path}`,
        { method, headers },
        { ...env, ...hook },
      );
    const { result } = await withFetch(
      async () => new Response(null, { status: 204 }),
      async () => call("/alerts/test", "POST"),
    );
    expect(result.status).toBe(204);
    const settings = await (await call("/settings", "GET")).text();
    expect(settings).toContain('"hasAlertWebhook":true');
    expect(settings).not.toContain("hooks.example");
  });
});

describe("the switch for sign-ups", () => {
  it("is off at first, and a deployed site needs Turnstile to turn it on", async () => {
    const settings = async () => (await callAdmin("/settings")).json<{ allowsSignUps: boolean }>();
    expect((await settings()).allowsSignUps).toBe(false);
    expect((await callAdmin("/settings", "PATCH", { allowsSignUps: true })).status).toBe(200);
    expect((await settings()).allowsSignUps).toBe(true);

    const deployed = { ...env, ENVIRONMENT: "production" };
    const input = { allowsSignUps: true };
    await expect(updateSettings(db, deployed, "admin", input)).rejects.toThrow("TURNSTILE");
    await updateSettings(db, deployed, "admin", { allowsSignUps: false });
    const ready = { ...deployed, TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };
    expect((await updateSettings(db, ready, "admin", input)).allowsSignUps).toBe(true);
  });
});

const chatSignIn = (username: string, password: string) =>
  fetchWorker("/api/auth/sign-in/username", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ username, password }),
  });
const create = async (username: string) =>
  (await callAdmin("/users", "POST", { username })).json<AdminUserPassword>();
const count = async (table: "user" | "account") =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n;
const auditText = async () =>
  JSON.stringify((await env.DB.prepare("SELECT * FROM admin_audit").all()).results);

describe("an account that an admin makes", () => {
  beforeEach(async () => {
    await env.DB.batch(
      ["DELETE FROM admin_accounts", "DELETE FROM admin_audit", "DELETE FROM rate_limit"].map(
        (sql) => env.DB.prepare(sql),
      ),
    );
  });

  it.each(["owner", "admin"] as const)(
    "has a password that signs in, made by an %s",
    async (role) => {
      const { call } = await signInAs(role);
      const response = await call("/users", "POST", { username: " Dan.Lee " });
      expect(response.status).toBe(201);
      const { user, password } = await response.json<AdminUserPassword>();
      expect(user).toMatchObject({ username: "dan.lee", name: "dan.lee", role: "user" });
      expect((await chatSignIn("dan.lee", password)).status).toBe(200);
      expect(await actions()).toContain("user.create");
      expect(await auditText()).not.toContain(password);
    },
  );

  it("is refused to support and to a visitor", async () => {
    const support = await signInAs("support");
    expect((await support.call("/users", "POST", { username: "dan" })).status).toBe(403);
    expect((await support.call("/users/ann/password", "POST", {})).status).toBe(403);
    for (const path of ["users", "users/ann/password"]) {
      const response = await adminApp.request(
        `${ADMIN_ORIGIN}/api/admin/${path}`,
        { method: "POST", headers: { Origin: ADMIN_ORIGIN }, body: '{"username":"dan"}' },
        env,
      );
      expect(response.status, path).toBe(401);
    }
    expect(await count("user")).toBe(3);
  });

  it("is made once when the same name is added twice at once", async () => {
    const responses = await Promise.all(
      [1, 2].map(() => callAdmin("/users", "POST", { username: "dan" })),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect([await count("user"), await count("account")]).toEqual([4, 1]);
  });

  it("needs a name of 3 to 30 letters, digits, dots or underscores", async () => {
    for (const username of ["ab", "dan lee", "a".repeat(31), "dan@x.com"]) {
      expect((await callAdmin("/users", "POST", { username })).status, username).toBe(400);
    }
    expect(await count("user")).toBe(3);
  });

  it("gets a new password that ends the sessions", async () => {
    const { user, password } = await create("dan");
    const signedIn = await chatSignIn("dan", password);
    const Cookie = signedIn.headers.getSetCookie()[0]?.split(";")[0] as string;

    const response = await callAdmin(`/users/${user.id}/password`, "POST", {});
    expect(response.status).toBe(200);
    const next = await response.json<AdminUserPassword>();
    expect((await chatSignIn("dan", password)).status).toBe(401);
    const old = await fetchWorker("/api/conversations", { headers: { Cookie, Origin: ORIGIN } });
    expect(old.status).toBe(401);
    expect((await chatSignIn("dan", next.password)).status).toBe(200);
    expect(await actions()).toContain("user.password");
    expect(await auditText()).not.toContain(next.password);
  });

  it("has no new password for a user who signs in another way", async () => {
    expect((await callAdmin("/users/ann/password", "POST", {})).status).toBe(404);
    expect(await count("account")).toBe(0);
    expect((await find("ann")).sessions).toBe(1);
  });
});
