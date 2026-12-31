import { LOCAL_AUTH_SECRET } from "./local-auth-secret.ts";
import { DAY_MS } from "./time.ts";

const SESSION_MS = 7 * DAY_MS;

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * A user and a session for the local database, and the cookie that belongs to it. For
 * tests and for developers with no OAuth app. A deployed Worker has another secret, so
 * this cookie is worth nothing there.
 */
export async function createDevSession({
  userId,
  token,
  secret = LOCAL_AUTH_SECRET,
}: {
  userId: string;
  token: string;
  secret?: string;
}): Promise<{ statements: string[]; cookie: string }> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(token)));
  const signed = `${token}.${btoa(String.fromCharCode(...signature))}`;

  const now = Date.now();
  const id = quote(userId);
  return {
    statements: [
      `INSERT OR IGNORE INTO user (id, name, email, email_verified)
       VALUES (${id}, ${id}, ${quote(`${userId}@example.test`)}, 1)`,
      `INSERT OR IGNORE INTO session (id, token, user_id, expires_at, updated_at)
       VALUES (${quote(token)}, ${quote(token)}, ${id}, ${now + SESSION_MS}, ${now})`,
    ],
    cookie: `better-auth.session_token=${encodeURIComponent(signed)}`,
  };
}
