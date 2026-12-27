import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { schema } from "@chatbot-ai/db/schema";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { LOCAL_AUTH_SECRET } from "./local-auth-secret";
import type { Env } from "./types";

type AuthEnv = Pick<
  Env,
  | "ENVIRONMENT"
  | "APP_ORIGIN"
  | "CHAT_PORT"
  | "BETTER_AUTH_SECRET"
  | "GOOGLE_CLIENT_ID"
  | "GOOGLE_CLIENT_SECRET"
  | "GITHUB_CLIENT_ID"
  | "GITHUB_CLIENT_SECRET"
>;

/** Sign-in is not configured. The message names settings, never their values. */
export class AuthSetupError extends Error {
  override name = "AuthSetupError";
}

/** The one origin that may change state or open a socket. */
export function getAppOrigin(env: AuthEnv): string {
  if (env.APP_ORIGIN) return new URL(env.APP_ORIGIN).origin;
  if (env.ENVIRONMENT !== "local") throw new AuthSetupError("APP_ORIGIN is missing");
  return `http://localhost:${env.CHAT_PORT || 5173}`;
}

/** Signs cookies. A deployed Worker needs a secret of its own. */
export function getSecret(env: AuthEnv): string {
  if (env.ENVIRONMENT === "local") return env.BETTER_AUTH_SECRET || LOCAL_AUTH_SECRET;
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET === LOCAL_AUTH_SECRET) {
    throw new AuthSetupError("BETTER_AUTH_SECRET is missing");
  }
  return env.BETTER_AUTH_SECRET;
}

const provider = (clientId?: string, clientSecret?: string) =>
  clientId && clientSecret ? { clientId, clientSecret } : undefined;

/** Create one per request (rule 4). */
export function createAuth(env: AuthEnv, db: DrizzleD1Database<typeof schema>) {
  const google = provider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  const github = provider(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);

  return betterAuth({
    baseURL: getAppOrigin(env),
    secret: getSecret(env),
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    socialProviders: { ...(google && { google }), ...(github && { github }) },
    account: { encryptOAuthTokens: true },
    // Only reached through the browser's own origin, so only this header is trusted.
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/*": { window: 60, max: 10 },
        // Every page load asks for the session, and guessing a token is not practical.
        "/get-session": false,
      },
    },
    plugins: [admin()],
  });
}

/** Better Auth checks a ban only when it creates a session, so check it on each request. */
export const isBanned = (
  user: { banned?: boolean | null; banExpires?: Date | null },
  now = Date.now(),
): boolean => user.banned === true && (!user.banExpires || user.banExpires.getTime() > now);
