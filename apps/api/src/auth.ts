import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { schema } from "@chatbot-ai/db/schema";
import { betterAuth } from "better-auth";
import { admin, anonymous, captcha, username } from "better-auth/plugins";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { hashPassword } from "./admin-accounts";
import { LOCAL_AUTH_SECRET } from "./local-auth-secret";
import type { SettingValues } from "./resolve-model";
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
  | "TURNSTILE_SITE_KEY"
  | "TURNSTILE_SECRET_KEY"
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

export const hasTurnstile = (env: AuthEnv): boolean =>
  Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

/** What an admin must do before strangers can create accounts, or null. */
export const signUpProblem = (env: AuthEnv): string | null =>
  env.ENVIRONMENT === "local" || hasTurnstile(env)
    ? null
    : "Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY on the server first.";

/** Off unless an admin turned it on, and never without Turnstile on a deployed site. */
export const allowsSignUps = (env: AuthEnv, values: SettingValues): boolean =>
  values.allows_sign_ups === "true" && signUpProblem(env) === null;

interface AuthOptions {
  canSignUp?: boolean;
  /** A guest signed in to an account. Takes over what the guest had, then removes it. */
  onGuestSignIn?: (guestId: string, userId: string) => Promise<void>;
}

/** Create one per request (rule 4). Without "canSignUp", only existing users can sign in. */
export function createAuth(
  env: AuthEnv,
  db: DrizzleD1Database<typeof schema>,
  { canSignUp = false, onGuestSignIn }: AuthOptions = {},
) {
  const provider = (clientId?: string, clientSecret?: string) =>
    clientId && clientSecret ? { clientId, clientSecret, disableSignUp: !canSignUp } : undefined;
  const google = provider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  const github = provider(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);

  return betterAuth({
    baseURL: getAppOrigin(env),
    secret: getSecret(env),
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    socialProviders: { ...(google && { google }), ...(github && { github }) },
    account: { encryptOAuthTokens: true },
    // Only for the accounts that an admin makes (#85). The server makes every password, which
    // is why one round of SHA-256 is enough. No route lets anyone sign up or choose one.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      password: {
        hash: async (password) => hashPassword(password),
        verify: async ({ hash, password }) => hashPassword(password) === hash,
      },
    },
    // For a callback that Better Auth cannot match to a sign-in, such as one opened twice.
    onAPIError: { errorURL: `${getAppOrigin(env)}/sign-in` },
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
    plugins: [
      admin(),
      username({
        usernameNormalization: (value) => value.trim().toLowerCase(),
        validationOrder: { username: "post-normalization" },
      }),
      // Guests (#57). index.ts decides who may start one, and usage.ts how much they may send.
      anonymous({
        generateName: () => "Guest",
        // onGuestSignIn removes the guest in the same batch that moves its chats. Without it
        // the guest stays, and the daily job removes it once its session has ended.
        disableDeleteAnonymousUser: true,
        onLinkAccount: ({ anonymousUser, newUser }) =>
          onGuestSignIn?.(anonymousUser.user.id, newUser.user.id),
      }),
      ...(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: env.TURNSTILE_SECRET_KEY,
              // A guest starts without a check: index.ts limits how many start from one address.
              // Nor does a password sign-in: nobody can guess a password that the server made.
              endpoints: ["/sign-in/social"],
              ...(env.ENVIRONMENT !== "local" && {
                allowedHostnames: [new URL(getAppOrigin(env)).hostname],
              }),
            }),
          ]
        : []),
    ],
  });
}

/** Better Auth checks a ban only when it creates a session, so check it on each request. */
export const isBanned = (
  user: { banned?: boolean | null; banExpires?: Date | null },
  now = Date.now(),
): boolean => user.banned === true && (!user.banExpires || user.banExpires.getTime() > now);
