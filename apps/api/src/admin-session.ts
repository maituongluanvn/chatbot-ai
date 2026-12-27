import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { AdminMe } from "@chatbot-ai/shared/admin";
import { decodeJwt, jwtVerify, SignJWT } from "jose";
import {
  ADMIN_USERNAME,
  type AdminAccount,
  findAccountById,
  findAccountByName,
  hashPassword,
} from "./admin-accounts";
import { getSecret } from "./auth";
import { isWithinRate } from "./rate-limit";
import type { Env } from "./types";

/** Only while ENVIRONMENT is "local". A deployed Worker refuses it. */
export const LOCAL_ADMIN_PASSWORD = "adminadmin";
const MIN_PASSWORD_LENGTH = 16;

export const SESSION_SECONDS = 12 * 60 * 60;
const AUDIENCE = "admin-site";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_LOGIN_ATTEMPTS = 5;

/**
 * The password of the built-in owner, or null when a deployed Worker has none that is safe to use.
 * It is a Worker secret and not a hash in D1, because a person chooses it: a slow hash does not fit in the CPU time of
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

/** Who the username and password belong to, or null. `password` is the one of the built-in owner. */
export async function checkAdminLogin(
  env: Pick<Env, "DB">,
  password: string,
  input: { username: string; password: string },
): Promise<SignedInAdmin | null> {
  const username = nameOf(input.username);
  if (username === ADMIN_USERNAME) {
    return isSame(input.password, password) ? builtInOwner(password) : null;
  }
  const account = await findAccountByName(env, username);
  const hasPassword = isSame(hashPassword(input.password), account?.passwordHash ?? "");
  return account && hasPassword ? toSignedIn(account) : null;
}

/** `credential` is what the session depends on: another password makes it worthless. */
export interface SignedInAdmin extends AdminMe {
  id: string;
  credential: string;
}

const builtInOwner = (password: string): SignedInAdmin => ({
  id: ADMIN_USERNAME,
  username: ADMIN_USERNAME,
  role: "owner",
  credential: password,
});

const toSignedIn = ({ id, username, role, passwordHash }: AdminAccount): SignedInAdmin => ({
  id,
  username,
  role,
  credential: passwordHash,
});

const sessionKey = (env: Env, credential: string) =>
  createHmac("sha256", getSecret(env)).update(`${AUDIENCE}:${credential}`).digest();

export const createAdminSession = (
  env: Env,
  credential: string,
  id = ADMIN_USERNAME,
): Promise<string> =>
  new SignJWT()
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(id)
    .setAudience(AUDIENCE)
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(sessionKey(env, credential));

/** The subject of a token whose signature is not checked yet. It only says which key to try. */
function readSubject(token: string): string | undefined {
  try {
    return decodeJwt(token).sub;
  } catch {
    return undefined;
  }
}

/**
 * Who this session belongs to, or null. The account is read on every request and the role is not
 * in the token, so a new role, a new password and a removal all apply at once.
 */
export async function readAdminSession(
  env: Env,
  password: string,
  token: string | undefined,
): Promise<SignedInAdmin | null> {
  const subject = token && readSubject(token);
  if (!subject) return null;
  let admin: SignedInAdmin;
  if (subject === ADMIN_USERNAME) {
    admin = builtInOwner(password);
  } else {
    const account = await findAccountById(env, subject);
    if (!account) return null;
    admin = toSignedIn(account);
  }
  return jwtVerify(token, sessionKey(env, admin.credential), {
    algorithms: ["HS256"],
    audience: AUDIENCE,
    subject,
    requiredClaims: ["exp"],
  }).then(
    () => admin,
    () => null,
  );
}

const nameOf = (username: string) => username.trim().toLowerCase();

/**
 * The built-in owner has a count of its own. Otherwise anyone with an account could guess that
 * password without end, by signing in as themselves before each fifth guess.
 */
const attemptKey = (address: string, username: string) =>
  `admin-login:${nameOf(username) === ADMIN_USERNAME ? "owner" : "team"}:${address}`;

/** Counts this attempt before the password is checked, so that parallel guesses count too. */
export const mayTryLogin = (
  env: Pick<Env, "DB">,
  address: string,
  username: string,
  now = Date.now(),
) => isWithinRate(env, attemptKey(address, username), MAX_LOGIN_ATTEMPTS, LOGIN_WINDOW_MS, now);

export const clearLoginAttempts = ({ DB }: Pick<Env, "DB">, address: string, username: string) =>
  DB.prepare("DELETE FROM rate_limit WHERE key = ?").bind(attemptKey(address, username)).run();
