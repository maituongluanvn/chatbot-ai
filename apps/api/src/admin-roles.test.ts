import type { AuditPage, UsageReport } from "@chatbot-ai/shared/admin";
import { ADMIN_ROLES, type AdminRole, type TeamMemberPassword } from "@chatbot-ai/shared/admin";
import { beforeEach, describe, expect, it } from "vitest";
import { adminApp } from "./admin-api";
import { LOCAL_ADMIN_PASSWORD } from "./admin-session";
import { ADMIN_ORIGIN, callAdmin, resetModels, signInAs } from "./test-admin";
import { env, signIn } from "./test-chat";
import { dayOf } from "./usage";

/** Who may use each route. A new route must be added here, or the first test fails. */
const EVERYONE = ADMIN_ROLES;
const NOT_VIEWER: AdminRole[] = ["owner", "admin", "support"];
const MANAGERS: AdminRole[] = ["owner", "admin"];
const ACCESS: Record<string, readonly AdminRole[]> = {
  "GET /session": EVERYONE,
  "GET /team": MANAGERS,
  "POST /team": MANAGERS,
  "PATCH /team/:id": MANAGERS,
  "POST /team/:id/password": MANAGERS,
  "DELETE /team/:id": MANAGERS,
  "GET /models": EVERYONE,
  "POST /models": MANAGERS,
  "PATCH /models/:id": MANAGERS,
  "POST /models/:id/test": MANAGERS,
  "POST /models/:id/default": MANAGERS,
  "DELETE /models/:id": MANAGERS,
  "GET /catalog": MANAGERS,
  "GET /connection": ["owner"],
  "PUT /connection": ["owner"],
  "DELETE /connection": ["owner"],
  "GET /settings": EVERYONE,
  "PATCH /settings": MANAGERS,
  "GET /audit": MANAGERS,
  "GET /logs": MANAGERS,
  "POST /alerts/test": MANAGERS,
  "GET /usage": EVERYONE,
  "GET /users": NOT_VIEWER,
  "POST /users": MANAGERS,
  "POST /users/:id/password": MANAGERS,
  "PATCH /users/:id": NOT_VIEWER,
  "DELETE /users/:id/sessions": NOT_VIEWER,
};
/** Signing in and out needs no role. */
const OPEN = ["POST /session", "DELETE /session"];

const password = LOCAL_ADMIN_PASSWORD;
const ROLE_ERROR = { error: "Your role does not allow this." };
const login = (username: string, secret: string, ip = "192.0.2.1") =>
  adminApp.request(
    `${ADMIN_ORIGIN}/api/admin/session`,
    {
      method: "POST",
      headers: { Origin: ADMIN_ORIGIN, "CF-Connecting-IP": ip },
      body: JSON.stringify({ username, password: secret }),
    },
    env,
  );
const auditText = async () => JSON.stringify(await (await callAdmin("/audit")).json<AuditPage>());

beforeEach(async () => {
  await resetModels();
  await env.DB.batch(["DELETE FROM session", "DELETE FROM user"].map((sql) => env.DB.prepare(sql)));
});

describe("the four roles", () => {
  it("are checked on every route that exists", () => {
    const routes = adminApp.routes
      .filter(({ method, path }) => method !== "ALL" && path.startsWith("/api/admin/"))
      .map(({ method, path }) => `${method} ${path.replace("/api/admin", "")}`)
      .filter((route) => !OPEN.includes(route));
    expect([...new Set(routes)].sort()).toEqual(Object.keys(ACCESS).sort());
  });

  it.each(ADMIN_ROLES)("let %s use its own routes and no others", async (role) => {
    const { call } = await signInAs(role);
    for (const [route, roles] of Object.entries(ACCESS)) {
      const [method, path] = route.split(" ") as [string, string];
      // An ID that does not exist and an empty body: enough to get past the check, and no further.
      const response = await call(
        path.replace(":id", "nope"),
        method,
        method === "GET" ? undefined : {},
      );
      const isRefused =
        response.status === 403 && (await response.text()) === JSON.stringify(ROLE_ERROR);
      expect(isRefused, `${role}: ${route} answered ${response.status}`).toBe(
        !roles.includes(role),
      );
    }
  });

  it("say who is signed in", async () => {
    const { call } = await signInAs("support", "sam");
    expect(await (await call("/session")).json()).toEqual({ username: "sam", role: "support" });
    expect(await (await callAdmin("/session")).json()).toEqual({
      username: "admin",
      role: "owner",
    });
  });

  it("apply at once when they change", async () => {
    const sam = await signInAs("support", "sam");
    expect((await sam.call("/audit")).status).toBe(403);
    expect((await sam.call("/logs")).status).toBe(403);
    await callAdmin(`/team/${sam.id}`, "PATCH", { role: "admin", password });
    expect((await sam.call("/audit")).status).toBe(200);
    expect((await sam.call("/logs")).status).toBe(200);
    await callAdmin(`/team/${sam.id}`, "PATCH", { role: "viewer", password });
    expect((await sam.call("/users")).status).toBe(403);
  });
});

describe("support", () => {
  it("suspends and signs out users, but not one with the admin role", async () => {
    for (const id of ["ann", "bea", "cat"]) await signIn(id);
    for (const id of ["bea", "cat"]) await callAdmin(`/users/${id}`, "PATCH", { role: "admin" });
    const { call } = await signInAs("support");
    expect((await call("/users/ann", "PATCH", { isBanned: true })).status).toBe(200);
    expect((await call("/users/ann", "PATCH", { isBanned: false })).status).toBe(200);
    expect((await call("/users/ann/sessions", "DELETE")).status).toBe(200);
    expect((await call("/users/bea", "PATCH", { isBanned: true })).status).toBe(403);
    expect((await call("/users/bea/sessions", "DELETE")).status).toBe(403);

    const admin = await signInAs("admin");
    expect((await admin.call("/users/bea", "PATCH", { isBanned: true })).status).toBe(200);
    expect((await call("/users/bea", "PATCH", { isBanned: false })).status).toBe(403);
  });

  it("changes neither the limits nor the role of a user", async () => {
    await signIn("ann");
    const { call } = await signInAs("support");
    for (const body of [{ role: "admin" }, { dailyMessages: 5, dailyTokens: null }]) {
      const response = await call("/users/ann", "PATCH", body);
      expect(response.status).toBe(403);
      expect((await callAdmin("/users/ann", "PATCH", body)).status).toBe(200);
    }
  });
});

it("a viewer sees the sums of the usage, but no names of users", async () => {
  await signIn("ann");
  await env.DB.prepare(
    "INSERT INTO usage_daily VALUES (?, 'ann', 'gpt-oss-120b', 2, 1, 100, 500000)",
  )
    .bind(dayOf(Date.now()))
    .run();
  const viewer = await (await (await signInAs("viewer")).call("/usage")).json<UsageReport>();
  expect(viewer.users).toEqual([]);
  expect(viewer.otherUsers).toEqual({
    count: 1,
    messages: 2,
    failures: 1,
    tokens: 100,
    costUsd: 0.5,
  });
  const support = await (await (await signInAs("support")).call("/usage")).json<UsageReport>();
  expect(support.users.map(({ label }) => label)).toEqual(["ann"]);
});

describe("the team", () => {
  it("adds someone who can sign in with the password, which is shown once", async () => {
    const sam = await signInAs("viewer", "sam");
    expect(sam.password.length).toBeGreaterThanOrEqual(32);
    expect((await login("sam", sam.password)).status).toBe(204);
    expect((await login(" Sam ", sam.password)).status).toBe(204);
    expect((await login("sam", "wrong")).status).toBe(401);
    expect((await login("admin", sam.password)).status).toBe(401);
    expect((await login("sam", password)).status).toBe(401);

    const row = await env.DB.prepare("SELECT * FROM admin_accounts").first();
    const seen = [JSON.stringify(row), await (await callAdmin("/team")).text(), await auditText()];
    for (const text of seen) {
      expect(text).toContain("sam");
      expect(text).not.toContain(sam.password);
    }
    for (const text of seen.slice(1)) expect(text).not.toContain(row?.password_hash);
  });

  it("does not take a name twice, a reserved name or one that is not valid", async () => {
    await signInAs("viewer", "sam");
    const add = async (username: string) =>
      (await callAdmin("/team", "POST", { username, role: "viewer", password })).status;
    for (const username of ["sam", "SAM", "admin", "Admin", "system"]) {
      expect(await add(username), username).toBe(409);
    }
    for (const username of ["", "ab", "a b c", "-sam", "sam@example.test", "x".repeat(33)]) {
      expect(await add(username), username).toBe(400);
    }
  });

  it("asks for the password again before every change", async () => {
    const sam = await signInAs("viewer", "sam");
    const changes = [
      ["POST", "/team", { username: "eve", role: "owner" }],
      ["PATCH", `/team/${sam.id}`, { role: "owner" }],
      ["POST", `/team/${sam.id}/password`, {}],
      ["DELETE", `/team/${sam.id}`, {}],
    ] as const;
    const before = await (await callAdmin("/team")).text();
    for (const [method, path, body] of changes) {
      expect((await callAdmin(path, method, body)).status).toBe(400);
      const wrong = await callAdmin(path, method, { ...body, password: "wrong" });
      expect([wrong.status, await wrong.json()]).toEqual([
        403,
        { error: "The admin password is wrong." },
      ]);
    }
    expect(await (await callAdmin("/team")).text()).toBe(before);
    expect((await login("sam", sam.password)).status).toBe(204);
  });

  it("lets an admin manage everyone but the owners", async () => {
    const ada = await signInAs("admin", "ada");
    const olga = await signInAs("owner", "olga");
    const own = { password: ada.password };
    for (const role of ["admin", "support", "viewer"]) {
      const added = await ada.call("/team", "POST", { username: `new-${role}`, role, ...own });
      expect(added.status).toBe(201);
      const { member } = await added.json<TeamMemberPassword>();
      expect(
        (await ada.call(`/team/${member.id}`, "PATCH", { role: "owner", ...own })).status,
      ).toBe(403);
      expect(
        (await ada.call(`/team/${member.id}`, "PATCH", { role: "viewer", ...own })).status,
      ).toBe(200);
      expect((await ada.call(`/team/${member.id}/password`, "POST", own)).status).toBe(200);
      expect((await ada.call(`/team/${member.id}`, "DELETE", own)).status).toBe(204);
    }
    const attempts = [
      ["POST", "/team", { username: "eve", role: "owner" }],
      ["PATCH", `/team/${olga.id}`, { role: "viewer" }],
      ["POST", `/team/${olga.id}/password`, {}],
      ["DELETE", `/team/${olga.id}`, {}],
      ["PATCH", `/team/${ada.id}`, { role: "owner" }],
    ] as const;
    for (const [method, path, body] of attempts) {
      const response = await ada.call(path, method, { ...body, ...own });
      expect(response.status, `${method} ${path}`).toBe(403);
      expect(await response.text()).toContain("Only an owner");
    }
    expect((await login("olga", olga.password)).status).toBe(204);
  });

  it("lets an owner manage other owners, and always keeps the built-in one", async () => {
    const olga = await signInAs("owner", "olga");
    const own = { password: olga.password };
    const otto = await signInAs("owner", "otto");
    expect((await olga.call(`/team/${otto.id}`, "PATCH", { role: "admin", ...own })).status).toBe(
      200,
    );
    for (const [method, path, body] of [
      ["PATCH", "/team/admin", { role: "viewer" }],
      ["POST", "/team/admin/password", {}],
      ["DELETE", "/team/admin", {}],
    ] as const) {
      expect((await olga.call(path, method, { ...body, ...own })).status).toBe(409);
    }
    // The second owner confirms with their own password, not with the one of the built-in owner.
    expect((await olga.call("/connection", "DELETE", { password })).status).toBe(403);
    expect((await olga.call("/connection", "DELETE", own)).status).toBe(409);
  });

  it("lets nobody change their own role or remove themselves", async () => {
    const olga = await signInAs("owner", "olga");
    const own = { password: olga.password };
    expect((await olga.call(`/team/${olga.id}`, "PATCH", { role: "viewer", ...own })).status).toBe(
      409,
    );
    expect((await olga.call(`/team/${olga.id}`, "DELETE", own)).status).toBe(409);
  });

  it("ends the sessions of someone who was removed or got a new password", async () => {
    const sam = await signInAs("support", "sam");
    const reset = await callAdmin(`/team/${sam.id}/password`, "POST", { password });
    const next = (await reset.json<TeamMemberPassword>()).password;
    expect((await sam.call("/session")).status).toBe(401);
    expect((await login("sam", sam.password)).status).toBe(401);
    expect((await login("sam", next)).status).toBe(204);

    expect((await callAdmin(`/team/${sam.id}`, "DELETE", { password })).status).toBe(204);
    expect((await login("sam", next)).status).toBe(401);
    // The same name later is another account, so an old session does not open it.
    const other = await signInAs("viewer", "sam");
    expect((await sam.call("/session")).status).toBe(401);
    expect((await other.call("/session")).status).toBe(200);
  });

  it("is in the audit log, with the name of who did it", async () => {
    const ada = await signInAs("admin", "ada");
    await ada.call("/settings", "PATCH", { systemPrompt: "Be brief." });
    await callAdmin(`/team/${ada.id}`, "PATCH", { role: "viewer", password });
    const { entries } = await (await callAdmin("/audit")).json<AuditPage>();
    expect(entries).toMatchObject([
      { actor: "admin", action: "team.role", target: "ada", after: { role: "viewer" } },
      { actor: "ada", action: "setting.edit" },
      { actor: "admin", action: "team.add", target: "ada", after: { role: "admin" } },
    ]);
  });
});

it("an own account does not help to guess the password of the built-in owner", async () => {
  const sam = await signInAs("viewer", "sam");
  const guesses: number[] = [];
  for (let round = 0; round < 6; round += 1) {
    guesses.push((await login("admin", "wrong")).status);
    expect((await login("sam", sam.password)).status).toBe(204);
  }
  expect(guesses).toEqual([401, 401, 401, 401, 401, 429]);
});
