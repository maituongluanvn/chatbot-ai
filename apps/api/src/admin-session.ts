import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { getSecret } from "./auth";
import type { Env } from "./types";

/** The one account of the admin site. It is separate from the chat app's users. */
export const ADMIN_USERNAME = "admin";
/** Only while ENVIRONMENT is "local". A deployed Worker refuses it. */
export const LOCAL_ADMIN_PASSWORD = "adminadmin";
const MIN_PASSWORD_LENGTH = 16;

export const SESSION_SECONDS = 12 * 60 * 60;
const AUDIENCE = "admin-site";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_LOGIN_ATTEMPTS = 5;

/**
 * The password in force, or null when a deployed Worker has none that is safe to use.
 * It is a Worker secret and not a hash in D1: a slow hash does not fit in the CPU time of
 * the Workers Free plan. The minimum length makes up for that, with the attempt limit.
 */
export function getAdminPassword(env: Env): string | null {
  if (env.ENVIRONMENT === "local") return env.ADMIN_PASSWORD || LOCAL_ADMIN_PASSWORD;
  const password = env.ADMIN_PASSWORD ?? "";
  return password.length >= MIN_PASSWORD_LENGTH ? password : null;
}

const digest = (value: string) => createHash("sha256").update(value).digest();
// Digests have one length, so the comparison does not reveal the length of the password.
const isSame = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function isAdminLogin(password: string, input: { username: string; password: string }) {
  const hasName = isSame(input.username, ADMIN_USERNAME);
  const hasPassword = isSame(input.password, password);
  return hasName && hasPassword;
}

/** Depends on the password, so changing the password signs everyone out. */
const sessionKey = (env: Env, password: string) =>
  createHmac("sha256", getSecret(env)).update(`${AUDIENCE}:${password}`).digest();

export const createAdminSession = (env: Env, password: string): Promise<string> =>
  new SignJWT()
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(ADMIN_USERNAME)
    .setAudience(AUDIENCE)
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(sessionKey(env, password));

export async function isAdminSession(
  env: Env,
  password: string,
  token: string | undefined,
): Promise<boolean> {
  if (!token) return false;
  return jwtVerify(token, sessionKey(env, password), {
    algorithms: ["HS256"],
    audience: AUDIENCE,
    subject: ADMIN_USERNAME,
    requiredClaims: ["exp"],
  }).then(
    () => true,
    () => false,
  );
}

const attemptKey = (address: string) => `admin-login:${address}`;

/** Counts this attempt before the password is checked, so that parallel guesses count too. */
export async function mayTryLogin(
  { DB }: Pick<Env, "DB">,
  address: string,
  now = Date.now(),
): Promise<boolean> {
  const key = attemptKey(address);
  const row = await DB.prepare(
    `INSERT INTO rate_limit (id, key, count, last_request) VALUES (?1, ?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN last_request <= ?3 THEN 1 ELSE count + 1 END,
       last_request = CASE WHEN last_request <= ?3 THEN ?2 ELSE last_request END
     RETURNING count`,
  )
    .bind(key, now, now - LOGIN_WINDOW_MS)
    .first<{ count: number }>();
  return row !== null && row.count <= MAX_LOGIN_ATTEMPTS;
}

export const clearLoginAttempts = ({ DB }: Pick<Env, "DB">, address: string) =>
  DB.prepare("DELETE FROM rate_limit WHERE key = ?").bind(attemptKey(address)).run();
