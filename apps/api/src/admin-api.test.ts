import { schema } from "@chatbot-ai/db/schema";
import type { AdminModel, AuditPage, LogsPage } from "@chatbot-ai/shared/admin";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { SignJWT } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_USERNAME } from "./admin-accounts";
import { adminApp } from "./admin-api";
import { testAndSetDefault, testModel } from "./admin-models";
import { createAdminSession } from "./admin-session";
import { getMockModel } from "./models";
import { ADMIN_ORIGIN, callAdmin, resetModels } from "./test-admin";
import { env, fetchWorker, request, signIn } from "./test-chat";
import type { Env } from "./types";

const db = drizzle(env.DB, { schema });

const ROUTES = [
  ["GET", "/session"],
  ["GET", "/team"],
  ["POST", "/team"],
  ["PATCH", "/team/someone"],
  ["POST", "/team/someone/password"],
  ["DELETE", "/team/someone"],
  ["GET", "/models"],
  ["POST", "/models"],
  ["PATCH", "/models/gpt-oss-120b"],
  ["POST", "/models/gpt-oss-120b/test"],
  ["POST", "/models/gpt-oss-120b/default"],
  ["DELETE", "/models/gpt-oss-120b"],
  ["GET", "/catalog"],
  ["GET", "/connection"],
  ["PUT", "/connection"],
  ["DELETE", "/connection"],
  ["GET", "/settings"],
  ["PATCH", "/settings"],
  ["GET", "/audit"],
  ["GET", "/logs"],
  ["GET", "/usage"],
  ["POST", "/users"],
  ["POST", "/users/someone/password"],
  ["GET", "/users"],
  ["PATCH", "/users/alice"],
  ["DELETE", "/users/alice/sessions"],
  ["POST", "/alerts/test"],
  ["GET", "/nothing-here"],
] as const;

const getModelRow = async (id: string) => {
  const { models } = await (await callAdmin("/models")).json<{ models: AdminModel[] }>();
  return models.find((model) => model.id === id);
};
const audit = async () => (await (await callAdmin("/audit")).json<AuditPage>()).entries;

beforeEach(resetModels);

describe("signing in to AdminApi", () => {
  const PASSWORD = "a-long-enough-password";
  const ORIGIN = "https://admin.example";
  const deployed: Env = {
    ...env,
    ENVIRONMENT: "production",
    ADMIN_ORIGIN: ORIGIN,
    ADMIN_PASSWORD: PASSWORD,
    BETTER_AUTH_SECRET: "a-secret-of-the-deployed-worker",
  };

  const call = (
    method: string,
    path: string,
    { cookie = "", body = {}, origin = ORIGIN, ip = "192.0.2.1", workerEnv = deployed } = {},
  ) =>
    adminApp.request(
      `${ORIGIN}/api/admin${path}`,
      {
        method,
        headers: { Origin: origin, Cookie: cookie, "CF-Connecting-IP": ip },
        ...(method !== "GET" && { body: JSON.stringify(body) }),
      },
      workerEnv,
    );
  const login = (password: string, options: Parameters<typeof call>[2] = {}) =>
    call("POST", "/session", { body: { username: "admin", password }, ...options });
  const cookieOf = (response: Response) => response.headers.get("Set-Cookie")?.split(";")[0] ?? "";

  const expectAll = async (status: number, options?: Parameters<typeof call>[2]) => {
    for (const [method, path] of ROUTES) {
      expect((await call(method, path, options)).status, `${method} ${path}`).toBe(status);
    }
  };

  it("lets the admin in with the password, with a cookie that scripts cannot read", async () => {
    const response = await login(PASSWORD);
    expect(response.status).toBe(204);
    const header = response.headers.get("Set-Cookie");
    for (const part of ["HttpOnly", "Secure", "SameSite=Strict"]) expect(header).toContain(part);
    expect((await call("GET", "/models", { cookie: cookieOf(response) })).status).toBe(200);
  });

  it("refuses a wrong username or password in the same way", async () => {
    const attempts = [
      await login("wrong"),
      await call("POST", "/session", { body: { username: "root", password: PASSWORD } }),
    ];
    for (const response of attempts) {
      expect(response.status).toBe(401);
      expect(response.headers.get("Set-Cookie")).toBeNull();
      expect(await response.json()).toEqual({ error: "Wrong username or password." });
    }
  });

  it("writes a refused login to the server logs, without the password", async () => {
    const response = await login("wrong-password", { ip: "192.0.2.9" });
    expect(response.status).toBe(401);
    const requestId = response.headers.get("X-Request-Id");
    expect(requestId).toEqual(expect.any(String));
    const { results } = await env.DB.prepare(
      "SELECT level, event, request_id, fields FROM server_logs WHERE event = 'admin.login.refused'",
    ).all<{ level: string; event: string; request_id: string | null; fields: string }>();
    expect(results).toEqual([
      { level: "warn", event: "admin.login.refused", request_id: requestId, fields: "{}" },
    ]);
    expect(JSON.stringify(results)).not.toContain("wrong-password");
  });

  it("refuses every route without a valid session", async () => {
    const session = await createAdminSession(deployed, PASSWORD);
    const [header, claims] = session.split(".");
    const key = new TextEncoder().encode("guessed");
    const forged = await new SignJWT({ sub: "admin", aud: "admin-site" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(key);
    const unsigned = `${btoa('{"alg":"none"}').replaceAll("=", "")}.${claims}.`;
    for (const token of ["", "x", `${header}.${claims}.x`, forged, unsigned]) {
      await expectAll(401, { cookie: `admin_session=${token}` });
    }
    await expectAll(401);
  });

  it("does not accept a chat user's session, even of a user with the admin role", async () => {
    const { Cookie } = await signIn("boss");
    await env.DB.prepare("UPDATE user SET role = 'admin' WHERE id = 'boss'").run();
    await expectAll(401, { cookie: Cookie });
  });

  it("ends a session after 12 hours, and when the password changes", async () => {
    const cookie = `admin_session=${await createAdminSession(deployed, PASSWORD)}`;
    const changed = { ...deployed, ADMIN_PASSWORD: "another-long-password" };
    await expectAll(401, { cookie, workerEnv: changed });

    vi.useFakeTimers({ now: Date.now() + 12 * 60 * 60 * 1000 + 1000, toFake: ["Date"] });
    try {
      await expectAll(401, { cookie });
    } finally {
      vi.useRealTimers();
    }
    expect((await call("GET", "/models", { cookie })).status).toBe(200);
  });

  it("does not accept the local password or a short one when deployed", async () => {
    for (const ADMIN_PASSWORD of [undefined, "", "adminadmin", "fifteen-letters"]) {
      for (const ENVIRONMENT of ["production", "staging", "Local", undefined]) {
        const workerEnv = { ...deployed, ENVIRONMENT, ADMIN_PASSWORD };
        expect((await login(ADMIN_PASSWORD || "adminadmin", { workerEnv })).status).toBe(500);
      }
      await expectAll(500, { workerEnv: { ...deployed, ADMIN_PASSWORD } });
    }
    // A session made with the local secret and password is worth nothing either.
    const local = await createAdminSession({ ...env, ENVIRONMENT: "local" }, "adminadmin");
    await expectAll(401, { cookie: `admin_session=${local}` });
  });

  it("stops guessing after five attempts from one address, even with the password", async () => {
    const guesses = await Promise.all(Array.from({ length: 5 }, () => login("wrong")));
    expect(guesses.map(({ status }) => status)).toEqual([401, 401, 401, 401, 401]);
    expect((await login(PASSWORD)).status).toBe(429);
    expect((await login(PASSWORD, { ip: "192.0.2.2" })).status).toBe(204);

    await env.DB.prepare("UPDATE rate_limit SET last_request = last_request - 900000").run();
    expect((await login(PASSWORD)).status).toBe(204);
  });

  it("does not count attempts from before a successful login", async () => {
    for (let round = 0; round < 3; round += 1) {
      for (let count = 0; count < 4; count += 1) await login("wrong");
      expect((await login(PASSWORD)).status).toBe(204);
    }
  });

  it("refuses a login or change from another origin, or when its own is not set", async () => {
    const cookie = `admin_session=${await createAdminSession(deployed, PASSWORD)}`;
    const changes = [...ROUTES.filter(([method]) => method !== "GET"), ["POST", "/session"]];
    for (const [method, path] of changes) {
      const origin = "https://chat.example";
      expect((await call(method, path, { cookie, origin })).status).toBe(403);
      const workerEnv = { ...deployed, ADMIN_ORIGIN: undefined };
      expect((await call(method, path, { cookie, workerEnv })).status).toBe(403);
    }
    // The right origin gets past the check, to the validation of the empty body.
    expect((await call("PATCH", "/settings", { cookie })).status).toBe(400);
  });

  it("removes the cookie on sign-out", async () => {
    const response = await call("DELETE", "/session");
    expect(response.headers.get("Set-Cookie")).toMatch(/^admin_session=;.*Max-Age=0/);
  });

  it("accepts admin / adminadmin locally", async () => {
    const response = await login("adminadmin", { workerEnv: { ...env, ADMIN_ORIGIN: ORIGIN } });
    expect(response.status).toBe(204);
  });
});

describe("the chat hostname", () => {
  it("has no admin routes, even for an admin", async () => {
    await request("/api/conversations", "admin");
    await env.DB.prepare("UPDATE user SET role = 'admin' WHERE id = 'admin'").run();
    for (const [method, path] of ROUTES) {
      const init = { method, ...(method !== "GET" && { body: "{}" }) };
      expect((await request(`/api/admin${path}`, "admin", init)).status).toBe(404);
      const anonymous = await fetchWorker(`/api/admin${path}`);
      expect(anonymous.status).toBe(404);
    }
  });
});

describe("models", () => {
  const newModel = {
    providerModelId: "@cf/example/tiny-1b",
    label: "Tiny",
    description: "",
    supportsTools: false,
    supportsImages: false,
    contextTokens: 8000,
    maxOutputTokens: 1000,
    reasoningEffort: null,
    inputPrice: 0.1,
    outputPrice: 0.2,
    dailyMessages: null,
  };

  it("start disabled, and can be enabled only after a test passes", async () => {
    const added = await callAdmin("/models", "POST", newModel);
    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({ id: "tiny-1b", enabled: false, health: "untested" });
    expect((await callAdmin("/models", "POST", newModel)).status).toBe(409);

    const enable = () => callAdmin("/models/tiny-1b", "PATCH", { enabled: true });
    expect((await enable()).status).toBe(409);

    const tested = await callAdmin("/models/tiny-1b/test", "POST");
    expect(await tested.json()).toMatchObject({ health: "ok", lastLatencyMs: expect.any(Number) });
    expect(await (await enable()).json()).toMatchObject({ enabled: true });
  });

  it("cannot be enabled after a failed test, whose content is not recorded", async () => {
    const failed = await testModel(db, env, ADMIN_USERNAME, "glm-5.3", () => {
      return new MockLanguageModelV4({
        doStream: async () => {
          throw new Error("echo: private");
        },
      });
    });
    expect(failed).toMatchObject({ health: "failed", lastError: "Error" });
    expect((await callAdmin("/models/glm-5.3", "PATCH", { enabled: true })).status).toBe(409);
    expect(JSON.stringify(await audit())).not.toContain("private");
  });

  it("are tested without their fallback", async () => {
    await callAdmin("/models/gpt-oss-120b", "PATCH", { fallbackModelId: "qwen3.8-27b" });
    const createModel = vi.fn(() => getMockModel("x"));
    await testModel(db, env, ADMIN_USERNAME, "gpt-oss-120b", createModel);
    expect(createModel).toHaveBeenCalledExactlyOnceWith(
      { kind: "mock" },
      expect.objectContaining({ id: "gpt-oss-120b" }),
    );
  });

  it("can have their own daily message limit for each user, or none", async () => {
    expect(await getModelRow("gpt-oss-120b")).toMatchObject({ dailyMessages: null });
    const limited = await callAdmin("/models/gpt-oss-120b", "PATCH", { dailyMessages: 25 });
    expect(limited.status).toBe(200);
    expect(await limited.json()).toMatchObject({ dailyMessages: 25 });
    expect(await getModelRow("gpt-oss-120b")).toMatchObject({ health: "ok", dailyMessages: 25 });
    expect(await callAdmin("/models/gpt-oss-120b", "PATCH", { dailyMessages: null })).toMatchObject(
      { status: 200 },
    );
    for (const dailyMessages of [-1, 100_001, "five"]) {
      expect(
        (await callAdmin("/models/gpt-oss-120b", "PATCH", { dailyMessages })).status,
        String(dailyMessages),
      ).toBe(400);
    }
    const added = await callAdmin("/models", "POST", {
      ...newModel,
      providerModelId: "@cf/example/limited-1b",
      dailyMessages: 5,
    });
    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({ id: "limited-1b", dailyMessages: 5 });
    expect((await callAdmin("/models/limited-1b", "DELETE")).status).toBe(204);
  });

  it("need a new test when the reasoning effort changes", async () => {
    await callAdmin("/models/qwen3.8-27b", "PATCH", { enabled: false });
    await callAdmin("/models/qwen3.8-27b", "PATCH", { reasoningEffort: "low" });
    expect(await getModelRow("qwen3.8-27b")).toMatchObject({ health: "untested" });
    expect((await callAdmin("/models/qwen3.8-27b", "PATCH", { enabled: true })).status).toBe(409);
  });

  it("cannot be disabled while they are the default", async () => {
    const disable = () => callAdmin("/models/gpt-oss-120b", "PATCH", { enabled: false });
    expect((await disable()).status).toBe(409);
    expect(await getModelRow("gpt-oss-120b")).toMatchObject({ enabled: true });

    await callAdmin("/settings", "PATCH", { defaultModelId: "qwen3.8-27b" });
    expect((await disable()).status).toBe(200);
  });

  it("cannot form a fallback loop", async () => {
    const setFallback = async (id: string, fallbackModelId: string | null) =>
      (await callAdmin(`/models/${id}`, "PATCH", { fallbackModelId })).status;
    expect(await setFallback("glm-5.3", "glm-5.3")).toBe(409);
    expect(await setFallback("glm-5.3", "nope")).toBe(409);
    expect(await setFallback("glm-5.3", "qwen3.8-27b")).toBe(200);
    expect(await setFallback("qwen3.8-27b", "gpt-oss-120b")).toBe(200);
    expect(await setFallback("gpt-oss-120b", "glm-5.3")).toBe(409);
    expect(await setFallback("glm-5.3", null)).toBe(200);
    expect(await setFallback("gpt-oss-120b", "glm-5.3")).toBe(200);
  });

  it("refuse values and fields that are not valid", async () => {
    for (const body of [{}, { inputPrice: -1 }, { health: "ok" }, { providerModelId: "x" }]) {
      expect((await callAdmin("/models/gpt-oss-120b", "PATCH", body)).status).toBe(400);
    }
    const tooLong = { maxOutputTokens: 5_000_000 };
    expect((await callAdmin("/models/gpt-oss-120b", "PATCH", tooLong)).status).toBe(409);
    expect((await callAdmin("/models/nope", "PATCH", { label: "x" })).status).toBe(404);
    for (const providerModelId of ["gpt-5", "dynamic/route", "https://api.openai.com/v1"]) {
      const other = { ...newModel, providerModelId };
      expect((await callAdmin("/models", "POST", other)).status, providerModelId).toBe(400);
    }
  });

  it("can be of another company, whose name stays in the ID", async () => {
    const other = { ...newModel, providerModelId: "openai/gpt-5" };
    const response = await callAdmin("/models", "POST", other);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: "openai-gpt-5", enabled: false });
    expect((await callAdmin("/models/openai-gpt-5", "DELETE")).status).toBe(204);
  });
});

describe("testing a model and making it the default", () => {
  const defaultId = async () =>
    (await (await callAdmin("/settings")).json<{ defaultModelId: string }>()).defaultModelId;

  it("is one step when the model passes", async () => {
    const response = await callAdmin("/models/glm-5.3/default", "POST");
    expect(await response.json()).toMatchObject({ enabled: true, isDefault: true, health: "ok" });
    expect(await defaultId()).toBe("glm-5.3");
  });

  it("changes neither the default nor the model's state when it fails", async () => {
    const failing = () =>
      new MockLanguageModelV4({
        doStream: async () => {
          throw new Error("no");
        },
      });
    await expect(testAndSetDefault(db, env, ADMIN_USERNAME, "glm-5.3", failing)).rejects.toThrow(
      "did not pass",
    );
    expect(await defaultId()).toBe("gpt-oss-120b");
    expect(await getModelRow("glm-5.3")).toMatchObject({ enabled: false, health: "failed" });
  });
});

describe("deleting a model", () => {
  const remove = async (id: string) => (await callAdmin(`/models/${id}`, "DELETE")).status;

  it("is refused while a setting, a fallback or a chat uses it", async () => {
    expect(await remove("gpt-oss-120b")).toBe(409);

    await callAdmin("/settings", "PATCH", { titleModelId: "qwen3.8-27b" });
    expect(await remove("qwen3.8-27b")).toBe(409);
    await callAdmin("/settings", "PATCH", { titleModelId: null });
    await callAdmin("/models/gpt-oss-120b", "PATCH", { fallbackModelId: "qwen3.8-27b" });
    expect(await remove("qwen3.8-27b")).toBe(409);
    await callAdmin("/models/gpt-oss-120b", "PATCH", { fallbackModelId: null });

    await request("/api/conversations", "alice", {
      method: "POST",
      body: JSON.stringify({}),
    });
    await env.DB.prepare("UPDATE conversations SET model_id = 'qwen3.8-27b'").run();
    expect(await remove("qwen3.8-27b")).toBe(409);
    await env.DB.prepare("UPDATE conversations SET model_id = NULL").run();
    expect(await getModelRow("qwen3.8-27b")).toBeDefined();
  });

  it("works for one that nothing uses, with an audit row", async () => {
    await callAdmin("/models", "POST", {
      providerModelId: "@cf/example/unused",
      label: "Unused",
      description: "",
      supportsTools: false,
      supportsImages: false,
      contextTokens: 8000,
      maxOutputTokens: 1000,
      reasoningEffort: null,
      inputPrice: 0.1,
      outputPrice: 0.2,
      dailyMessages: null,
    });
    expect(await remove("unused")).toBe(204);
    expect(await getModelRow("unused")).toBeUndefined();
    expect(await remove("unused")).toBe(404);
    expect((await audit())[0]).toMatchObject({ action: "model.delete", target: "unused" });
  });
});

describe("settings", () => {
  it("accept only an enabled model as the default or title model", async () => {
    for (const key of ["defaultModelId", "titleModelId"]) {
      expect((await callAdmin("/settings", "PATCH", { [key]: "glm-5.3" })).status).toBe(409);
      expect((await callAdmin("/settings", "PATCH", { [key]: "qwen3.8-27b" })).status).toBe(200);
    }
    expect((await callAdmin("/settings", "PATCH", { defaultModelId: null })).status).toBe(400);
    const cleared = await callAdmin("/settings", "PATCH", { titleModelId: null });
    expect(await cleared.json()).toMatchObject({
      defaultModelId: "qwen3.8-27b",
      titleModelId: null,
    });
  });
});

describe("the audit log", () => {
  it("records who changed what, with the values before and after", async () => {
    await callAdmin("/models/qwen3.8-27b", "PATCH", { inputPrice: 0.5 });
    await callAdmin("/settings", "PATCH", { systemPrompt: "Be brief." });
    expect(await audit()).toMatchObject([
      { actor: "admin", action: "setting.edit", target: "system_prompt", after: "Be brief." },
      {
        action: "model.edit",
        target: "qwen3.8-27b",
        before: { inputPrice: 0.45 },
        after: { inputPrice: 0.5 },
      },
    ]);
  });

  it("has no row for a refused change or one that changes nothing", async () => {
    await callAdmin("/models/gpt-oss-120b", "PATCH", { enabled: false });
    await callAdmin("/settings", "PATCH", { defaultModelId: "glm-5.3" });
    await callAdmin("/models/gpt-oss-120b", "PATCH", { enabled: true });
    expect(await audit()).toEqual([]);
  });

  it("pages from the newest row to the oldest", async () => {
    for (const systemPrompt of ["1", "2", "3"]) {
      await callAdmin("/settings", "PATCH", { systemPrompt });
    }
    const first = await (await callAdmin("/audit?limit=2")).json<AuditPage>();
    expect(first.entries.map(({ after }) => after)).toEqual(["3", "2"]);
    const rest = await callAdmin(`/audit?limit=2&before=${first.nextBefore}`);
    expect(await rest.json()).toMatchObject({ entries: [{ after: "1" }], nextBefore: null });
  });
});

describe("the server logs", () => {
  it("returns the rows that match the filters, newest first", async () => {
    const now = Date.now();
    const add = (level: string, event: string, requestId: string | null, fields: object) =>
      env.DB.prepare(
        "INSERT INTO server_logs (at, level, event, request_id, fields) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(now, level, event, requestId, JSON.stringify(fields))
        .run();
    await add("info", "chat.turn.ended", "r1", { modelId: "m", latencyMs: 12 });
    await add("warn", "admin.login.refused", "r2", {});
    const page = await (
      await callAdmin("/logs?level=warn&event=admin.login.refused&request=r2")
    ).json<LogsPage>();
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({
      level: "warn",
      event: "admin.login.refused",
      requestId: "r2",
      fields: {},
    });
    const all = await (await callAdmin("/logs")).json<LogsPage>();
    expect(all.entries.map(({ event }) => event)).toEqual([
      "admin.login.refused",
      "chat.turn.ended",
    ]);
    expect((await callAdmin("/logs?range=2d")).status).toBe(400);
  });

  it("returns no row older than 30 days", async () => {
    await env.DB.prepare(
      "INSERT INTO server_logs (at, level, event, request_id, fields) VALUES (?, 'info', 'old', NULL, '{}')",
    )
      .bind(Date.now() - 31 * 24 * 60 * 60 * 1000)
      .run();
    const page = await (await callAdmin("/logs?range=30d")).json<LogsPage>();
    expect(page.entries).toEqual([]);
  });
});

it("accepts changes only from the admin app's own origin when local too", async () => {
  const response = await adminApp.request(
    `${ADMIN_ORIGIN}/api/admin/settings`,
    { method: "PATCH", headers: { Origin: "http://localhost:5173" }, body: "{}" },
    env,
  );
  expect(response.status).toBe(403);
});
