import { schema } from "@chatbot-ai/db/schema";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowsSignUps, createAuth, signUpProblem } from "./auth";
import worker from "./index";
import { env, fetchWorker, ORIGIN, request, signIn } from "./test-chat";
import type { Env } from "./types";

const db = drizzle(env.DB, { schema });
const github = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" };
const turnstile = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };

/** Everything outside the Worker: GitHub's answers, and Turnstile's. */
const stubServices = (email: string, isHuman = true) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("siteverify")) {
      return Response.json({ success: isHuman, hostname: "localhost" });
    }
    if (url.includes("access_token")) {
      return Response.json({ access_token: "token", token_type: "bearer", scope: "user:email" });
    }
    if (url.endsWith("/user/emails")) {
      return Response.json([{ email, primary: true, verified: true }]);
    }
    if (url.endsWith("/user")) return Response.json({ id: 77, login: "new", name: "New", email });
    throw new Error(`Unexpected request to ${url}`);
  });

const start = (workerEnv: Env, canSignUp: boolean, headers: Record<string, string> = {}) =>
  createAuth(workerEnv, db, { canSignUp }).handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
      body: JSON.stringify({ provider: "github", callbackURL: "/", errorCallbackURL: "/sign-in" }),
    }),
  );

/** Signs in with GitHub up to the redirect back to the app. */
async function signInWithGitHub(canSignUp: boolean) {
  const workerEnv = { ...env, ...github };
  const started = await start(workerEnv, canSignUp);
  const { url } = await started.json<{ url: string }>();
  const state = new URL(url).searchParams.get("state");
  const cookie = started.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const response = await createAuth(workerEnv, db, { canSignUp }).handler(
    new Request(`${ORIGIN}/api/auth/callback/github?code=c&state=${state}`, {
      headers: { Cookie: cookie },
    }),
  );
  return {
    location: response.headers.get("Location") ?? "",
    hasSession: response.headers.getSetCookie().some((value) => value.includes("session_token=")),
  };
}

const countUsers = async (email: string) =>
  (await env.DB.prepare("SELECT 1 FROM user WHERE email = ?").bind(email).all()).results.length;

beforeEach(() => env.DB.prepare("DELETE FROM rate_limit").run());
afterEach(() => vi.restoreAllMocks());

describe("sign-ups", () => {
  it("refuses a new user while they are closed, and creates nothing", async () => {
    stubServices("closed@example.test");
    const { location, hasSession } = await signInWithGitHub(false);
    expect(location).toContain("/sign-in");
    expect(new URL(location, ORIGIN).searchParams.get("error")).toBe("signup_disabled");
    expect(hasSession).toBe(false);
    expect(await countUsers("closed@example.test")).toBe(0);
  });

  it("lets a new user in while they are open, and an existing one also when closed", async () => {
    stubServices("open@example.test");
    expect((await signInWithGitHub(true)).hasSession).toBe(true);
    expect(await countUsers("open@example.test")).toBe(1);

    const again = await signInWithGitHub(false);
    expect(again.hasSession).toBe(true);
    expect(again.location).not.toContain("error");
    expect(await countUsers("open@example.test")).toBe(1);
  });

  it("are closed by default, and on a deployed site without Turnstile", () => {
    const on = { allows_sign_ups: "true" };
    const deployed = { ENVIRONMENT: "production" };
    expect(allowsSignUps({ ENVIRONMENT: "local" }, {})).toBe(false);
    expect(allowsSignUps({ ENVIRONMENT: "local" }, on)).toBe(true);
    expect(allowsSignUps(deployed, on)).toBe(false);
    expect(allowsSignUps({ ...deployed, TURNSTILE_SITE_KEY: "site" }, on)).toBe(false);
    expect(allowsSignUps({ ...deployed, ...turnstile }, on)).toBe(true);
    expect(signUpProblem({ ...deployed, ...turnstile })).toBeNull();
  });
});

describe("Turnstile", () => {
  const guarded = { ...env, ...github, ...turnstile };

  it("stops a sign-in without a token, or with one that Cloudflare refuses", async () => {
    const fetch = stubServices("x@example.test", false);
    expect((await start(guarded, true)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    const refused = await start(guarded, true, { "x-captcha-response": "bad" });
    expect(refused.status).toBe(403);
  });

  it("lets a sign-in with a good token start", async () => {
    stubServices("x@example.test");
    const response = await start(guarded, true, { "x-captcha-response": "good" });
    expect(response.status).toBe(200);
  });

  it("gives the page the site key, and never the secret", async () => {
    const response = await worker.fetch(
      new Request(`${ORIGIN}/api/sign-in-options`),
      { ...env, ...turnstile, TURNSTILE_SECRET_KEY: "do-not-show" },
      {} as ExecutionContext,
    );
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ allowsSignUps: false, turnstileSiteKey: "site" });
    expect(text).not.toContain("do-not-show");
  });
});

describe("the gate in front of the site", () => {
  const call = async (IS_PUBLIC?: string) =>
    worker.fetch(
      new Request(`${ORIGIN}/api/conversations`, { headers: await signIn("gate") }),
      {
        ...env,
        ENVIRONMENT: "production",
        APP_ORIGIN: ORIGIN,
        BETTER_AUTH_SECRET: "another-secret-for-this-test",
        TEAM_DOMAIN: "team.example",
        CHAT_POLICY_AUD: "aud",
        IS_PUBLIC,
      },
      { waitUntil: () => {} } as unknown as ExecutionContext,
    );

  it("stays closed unless the site is public, and then still needs a session", async () => {
    for (const value of [undefined, "", "false", "1", "TRUE"]) {
      expect(await (await call(value)).json()).toEqual({ error: "Unauthorized" });
    }
    expect((await call("true")).status).toBe(401);
    // With the secret that signed the session, the same request is let in.
    const response = await worker.fetch(
      new Request(`${ORIGIN}/api/models`, { headers: await signIn("gate") }),
      { ...env, IS_PUBLIC: "true" },
      {} as ExecutionContext,
    );
    expect(response.status).toBe(200);
  });
});

it("sends security headers with every answer of the API", async () => {
  for (const response of [
    await fetchWorker("/api/health"),
    await fetchWorker("/api/conversations"),
    await request("/api/models", "alice"),
  ]) {
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Strict-Transport-Security")).toBeTruthy();
    expect(response.headers.get("X-Request-Id")).toBeTruthy();
  }
});
