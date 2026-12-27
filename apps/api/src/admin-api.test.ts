import { schema } from "@chatbot-ai/db/schema";
import type { AdminModel, AuditPage } from "@chatbot-ai/shared/admin";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminApp } from "./admin-api";
import { testModel } from "./admin-models";
import { LOCAL_ADMIN } from "./local-admin";
import { getMockModel } from "./models";
import { ADMIN_ORIGIN, callAdmin, resetModels } from "./test-admin";
import { env, fetchWorker, request } from "./test-chat";
import type { Env } from "./types";

const db = drizzle(env.DB, { schema });

const ROUTES = [
  ["GET", "/models"],
  ["POST", "/models"],
  ["PATCH", "/models/gpt-oss-120b"],
  ["POST", "/models/gpt-oss-120b/test"],
  ["GET", "/settings"],
  ["PATCH", "/settings"],
  ["GET", "/audit"],
] as const;

const getModelRow = async (id: string) => {
  const { models } = await (await callAdmin("/models")).json<{ models: AdminModel[] }>();
  return models.find((model) => model.id === id);
};
const audit = async () => (await (await callAdmin("/audit")).json<AuditPage>()).entries;

beforeEach(resetModels);

describe("who may use AdminApi when deployed", () => {
  const deployed: Env = {
    ...env,
    ENVIRONMENT: "production",
    TEAM_DOMAIN: "team.example",
    ADMIN_POLICY_AUD: "admin",
    ADMIN_ORIGIN: "https://admin.example",
  };
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;

  const token = (claims: Record<string, unknown>, audience = "admin") =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k" })
      .setIssuer("https://team.example")
      .setAudience(audience)
      .setExpirationTime("1h")
      .sign(keys.privateKey);

  const call = (method: string, path: string, jwt?: string, workerEnv = deployed) =>
    adminApp.request(
      `https://admin.example/api/admin${path}`,
      {
        method,
        headers: {
          Origin: "https://admin.example",
          ...(jwt && { "Cf-Access-Jwt-Assertion": jwt }),
        },
        ...(method !== "GET" && { body: "{}" }),
      },
      workerEnv,
    );

  const addUser = (id: string, role: string | null, banned = 0) =>
    env.DB.prepare(
      `INSERT OR REPLACE INTO user (id, name, email, email_verified, role, banned)
       VALUES (?1, ?1, ?1 || '@example.com', 1, ?2, ?3)`,
    )
      .bind(id, role, banned)
      .run();

  beforeEach(async () => {
    keys = await generateKeyPair("RS256", { extractable: true });
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k", alg: "RS256" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [jwk] })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const expectAll = async (status: number, jwt?: string, workerEnv?: Env) => {
    for (const [method, path] of ROUTES) {
      expect((await call(method, path, jwt, workerEnv)).status, `${method} ${path}`).toBe(status);
    }
  };

  it("lets an admin in, whatever the case of the email", async () => {
    await addUser("boss", "admin");
    const jwt = await token({ email: "Boss@Example.com" });
    expect((await call("GET", "/models", jwt)).status).toBe(200);
  });

  it("refuses a valid Access user who is not an admin, on every route", async () => {
    await addUser("carol", "user");
    await expectAll(403, await token({ email: "carol@example.com" }));
  });

  it("refuses an unknown user and a banned admin, on every route", async () => {
    await addUser("dave", "admin", 1);
    await expectAll(403, await token({ email: "nobody@example.com" }));
    await expectAll(403, await token({ email: "dave@example.com" }));
  });

  it("refuses a missing token, the chat app's token and one without an email", async () => {
    await addUser("boss", "admin");
    await expectAll(401);
    await expectAll(401, await token({ email: "boss@example.com" }, "chat"));
    await expectAll(401, await token({ common_name: "service" }));
  });

  it("does not use the local admin outside the local environment", async () => {
    for (const ENVIRONMENT of ["production", "staging", "Local", "", undefined]) {
      await expectAll(401, undefined, { ...deployed, ENVIRONMENT });
    }
    await expectAll(500, undefined, { ...deployed, ADMIN_POLICY_AUD: undefined });
  });

  it("refuses a change from another origin, or when its own origin is not set", async () => {
    await addUser("boss", "admin");
    const jwt = await token({ email: "boss@example.com" });
    const changes = ROUTES.filter(([method]) => method !== "GET");
    for (const ADMIN_ORIGIN of ["https://chat.example", undefined]) {
      for (const [method, path] of changes) {
        expect((await call(method, path, jwt, { ...deployed, ADMIN_ORIGIN })).status).toBe(403);
      }
    }
    // The right origin gets past the check, to the validation of the empty body.
    expect((await call("PATCH", "/settings", jwt)).status).toBe(400);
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
    const failed = await testModel(db, env, LOCAL_ADMIN.id, "glm-5.3", () => {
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
    await testModel(db, env, LOCAL_ADMIN.id, "gpt-oss-120b", createModel);
    expect(createModel).toHaveBeenCalledExactlyOnceWith(
      env,
      expect.objectContaining({ id: "gpt-oss-120b" }),
    );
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
    const other = { ...newModel, providerModelId: "openai/gpt-5" };
    expect((await callAdmin("/models", "POST", other)).status).toBe(400);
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
      { actor: "Local admin", action: "setting.edit", target: "system_prompt", after: "Be brief." },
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

it("accepts changes only from the admin app's own origin when local too", async () => {
  const response = await adminApp.request(
    `${ADMIN_ORIGIN}/api/admin/settings`,
    { method: "PATCH", headers: { Origin: "http://localhost:5173" }, body: "{}" },
    env,
  );
  expect(response.status).toBe(403);
});
