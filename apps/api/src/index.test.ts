import { schema } from "@chatbot-ai/db/schema";
import { streamText } from "ai";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it, vi } from "vitest";
import { createAuth, getAppOrigin } from "./auth";
import worker from "./index";
import { LOCAL_AUTH_SECRET } from "./local-auth-secret";
import { environmentConnection, getModel } from "./models";
import { createConversation, env, fetchWorker, ORIGIN, request, signIn } from "./test-chat";
import type { Env } from "./types";

const local = { ...env, ENVIRONMENT: "local" };
const upgrade = { Upgrade: "websocket" };

const callWorker = (path: string, workerEnv: Env, init?: RequestInit) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, init), workerEnv, {} as ExecutionContext);

describe("GET /api/health", () => {
  it("returns the version, environment and database status", async () => {
    const response = await fetchWorker("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      version: expect.any(String),
      environment: "local",
      database: "connected",
    });
  });
});

describe("a deployed Worker", () => {
  const access = { TEAM_DOMAIN: "team.example", CHAT_POLICY_AUD: "aud" };

  it("stays closed when ENVIRONMENT or the Access settings are missing", async () => {
    const response = await callWorker("/api/health", { ...env, ENVIRONMENT: undefined });
    expect(response.status).toBe(500);
  });

  it("refuses a signed-in user who did not come through Access", async () => {
    const headers = await signIn("alice");
    const deployed = { ...env, ...access, ENVIRONMENT: "production", APP_ORIGIN: ORIGIN };
    const response = await callWorker("/api/conversations", deployed, { headers });
    expect(response.status).toBe(401);
  });

  it("never uses the local secret or a guessed origin", () => {
    const settings = { ENVIRONMENT: "production", APP_ORIGIN: "https://chat.example" };
    const db = drizzle(env.DB, { schema });
    expect(() => createAuth(settings, db)).toThrow("BETTER_AUTH_SECRET is missing");
    expect(() => createAuth({ ...settings, BETTER_AUTH_SECRET: LOCAL_AUTH_SECRET }, db)).toThrow(
      "BETTER_AUTH_SECRET is missing",
    );
    expect(() => getAppOrigin({ ENVIRONMENT: "production" })).toThrow("APP_ORIGIN is missing");
  });
});

describe("sign-in", () => {
  it("refuses every private route without a valid session", async () => {
    const id = await createConversation("alice");
    const { Cookie } = await signIn("alice");
    const forged = `${Cookie.slice(0, Cookie.indexOf("."))}.session_token=token-alice.forged`;
    for (const cookie of ["", forged]) {
      const headers = { Origin: ORIGIN, Cookie: cookie };
      const attempts = [
        fetchWorker("/api/conversations", { headers }),
        fetchWorker("/api/conversations", { headers, method: "POST", body: "{}" }),
        fetchWorker(`/api/conversations/${id}`, { headers, method: "DELETE" }),
        fetchWorker(`/agents/chat-agent/${id}/get-messages`, { headers }),
        fetchWorker(`/agents/chat-agent/${id}`, { headers: { ...headers, ...upgrade } }),
      ];
      for (const response of await Promise.all(attempts)) expect(response.status).toBe(401);
    }
  });

  it("refuses an expired session", async () => {
    const headers = await signIn("expired");
    await env.DB.prepare("UPDATE session SET expires_at = 1 WHERE user_id = 'expired'").run();
    expect((await fetchWorker("/api/conversations", { headers })).status).toBe(401);
  });

  it("sends the user to the provider, and offers no password sign-in", async () => {
    const configured = { ...local, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
    const post = (path: string, body: unknown) =>
      callWorker(path, configured, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    const social = await post("/api/auth/sign-in/social", { provider: "google", callbackURL: "/" });
    expect(social.status).toBe(200);
    const url = new URL((await social.json<{ url: string }>()).url);
    expect(url.hostname).toBe("accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/google`);

    const user = { email: "a@example.com", password: "long-password", name: "A" };
    for (const path of ["/api/auth/sign-up/email", "/api/auth/sign-in/email"]) {
      const response = await post(path, user);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.headers.get("Set-Cookie")).toBeNull();
    }
  });

  it("limits sign-in attempts, counted in D1 for each address", async () => {
    const attempt = (ip: string) =>
      fetchWorker("/api/auth/sign-in/social", {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": ip },
        body: JSON.stringify({ provider: "google" }),
      });
    for (let count = 0; count < 10; count += 1) {
      expect((await attempt("192.0.2.1")).status).not.toBe(429);
    }
    expect((await attempt("192.0.2.1")).status).toBe(429);
    expect((await attempt("192.0.2.2")).status).not.toBe(429);

    const row = await env.DB.prepare(
      "SELECT count FROM rate_limit WHERE key LIKE '%192.0.2.1%'",
    ).first();
    expect(row).toEqual({ count: 10 });
  });

  it("hides the admin plugin's routes, even from an admin", async () => {
    await signIn("admin");
    await env.DB.prepare("UPDATE user SET role = 'admin' WHERE id = 'admin'").run();
    expect((await request("/api/auth/admin/list-users", "admin")).status).toBe(404);
    expect((await request("/api/auth/x/..%2fadmin/list-users", "admin")).status).toBe(404);
    expect((await request("/api/admin/models", "admin")).status).toBe(404);
  });

  it("does not let a user make themselves an admin", async () => {
    await request("/api/auth/update-user", "mallory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Mallory", role: "admin" }),
    });
    const user = await env.DB.prepare("SELECT role FROM user WHERE id = 'mallory'").first();
    expect(user?.role).not.toBe("admin");
  });
});

describe("Origin check", () => {
  it("refuses another site's writes and WebSocket upgrades, and allows its own", async () => {
    const id = await createConversation("alice");
    const headers = await signIn("alice");
    const send = (path: string, init: RequestInit, origin?: string) =>
      fetchWorker(path, {
        ...init,
        headers: { Cookie: headers.Cookie, ...init.headers, ...(origin && { Origin: origin }) },
      });

    for (const origin of [undefined, "null", "https://evil.example", `${ORIGIN}.evil.example`]) {
      const create = await send("/api/conversations", { method: "POST", body: "{}" }, origin);
      expect(create.status).toBe(403);
      const remove = await send(`/api/conversations/${id}`, { method: "DELETE" }, origin);
      expect(remove.status).toBe(403);
      const socket = await send(`/agents/chat-agent/${id}`, { headers: upgrade }, origin);
      expect(socket.status).toBe(403);
      expect(socket.webSocket).toBeNull();
    }

    const allowed = await send(`/agents/chat-agent/${id}`, { headers: upgrade }, ORIGIN);
    expect(allowed.status).toBe(101);
    allowed.webSocket?.accept();
    allowed.webSocket?.close();
  });
});

type Args = Parameters<typeof getModel> extends [unknown, ...infer Rest] ? Rest : never;

describe("getModel with the values of the deployment", () => {
  const create = (env: Parameters<typeof environmentConnection>[0], ...rest: Args) =>
    getModel(environmentConnection(env), ...rest);
  const credentials = { AI_ACCOUNT_ID: "account", AI_API_TOKEN: "token", AI_GATEWAY_ID: "gateway" };
  const binding = {} as Ai;
  const glm = { providerModelId: "@cf/zai-org/glm-5.3", reasoningEffort: "low" } as const;

  it("uses the mock locally without credentials", () => {
    expect(create({ ENVIRONMENT: "local" }, glm).modelId).toBe(`mock:${glm.providerModelId}`);
  });

  it("uses the AI Gateway REST API locally with all credentials", () => {
    const model = create({ ENVIRONMENT: "local", ...credentials }, glm);
    expect(model.modelId).toBe(glm.providerModelId);
  });

  it("sends a model of another company to the same gateway, which must not log it", async () => {
    const fetched = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      const chunk = {
        choices: [{ index: 0, delta: { role: "assistant", content: "Hi" }, finish_reason: "stop" }],
      };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
        headers: { "Content-Type": "text/event-stream" },
      });
    });
    vi.stubGlobal("fetch", fetched);
    try {
      const claude = { providerModelId: "anthropic/claude-opus-5.6", reasoningEffort: null };
      const model = create({ ENVIRONMENT: "local", ...credentials }, claude);
      expect(await streamText({ model, prompt: "Hello", maxRetries: 0 }).text).toBe("Hi");
    } finally {
      vi.unstubAllGlobals();
    }
    const request = new Request(...(fetched.mock.calls[0] as [string, RequestInit]));
    expect(request.url).toMatch(
      /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/account\/ai\/v1\/chat\/completions$/,
    );
    expect(request.headers.get("Authorization")).toBe("Bearer token");
    expect(request.headers.get("cf-aig-gateway-id")).toBe("gateway");
    expect(request.headers.get("cf-aig-collect-log")).toBe("false");
    expect(request.headers.get("cf-aig-skip-cache")).toBe("true");
    expect(await request.text()).toContain("anthropic/claude-opus-5.6");
  });

  it("names the credentials that are missing", () => {
    expect(() => create({ ENVIRONMENT: "local", ...credentials, AI_API_TOKEN: "" }, glm)).toThrow(
      "Missing: AI_API_TOKEN",
    );
  });

  it("uses the binding when deployed, with the model the server chose", () => {
    const model = create({ ENVIRONMENT: "production", AI: binding, AI_GATEWAY_ID: "gateway" }, glm);
    expect(model.modelId).toBe("@cf/zai-org/glm-5.3");
  });

  it("never falls back to the mock when deployed", () => {
    expect(() => create({ ENVIRONMENT: "production", AI: binding }, glm)).toThrow(
      "AI_GATEWAY_ID is missing",
    );
    expect(() => create({}, glm)).toThrow("The AI binding is missing");
  });

  it("answers with the fallback, at its own reasoning effort, when the model is refused", async () => {
    const calls: { model: string; effort: unknown }[] = [];
    const run = async (model: string, inputs: { reasoning_effort?: unknown }) => {
      calls.push({ model, effort: inputs.reasoning_effort });
      if (model === glm.providerModelId) return new Response("{}", { status: 403 });
      const chunk = {
        choices: [{ index: 0, delta: { role: "assistant", content: "Hi" }, finish_reason: "stop" }],
      };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
        headers: { "Content-Type": "text/event-stream" },
      });
    };
    const model = create(
      { ENVIRONMENT: "production", AI: { run } as unknown as Ai, AI_GATEWAY_ID: "gateway" },
      glm,
      [{ providerModelId: "@cf/openai/gpt-oss-120b", reasoningEffort: "high" }],
    );
    const result = streamText({ model, prompt: "Hello", maxRetries: 0 });

    expect(await result.text).toBe("Hi");
    expect((await result.providerMetadata)?.cloudflare?.model).toBe("@cf/openai/gpt-oss-120b");
    expect(calls).toEqual([
      { model: glm.providerModelId, effort: "low" },
      { model: "@cf/openai/gpt-oss-120b", effort: "high" },
    ]);
  });
});
