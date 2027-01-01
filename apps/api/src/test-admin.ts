import { exports } from "cloudflare:workers";
import type { AdminRole, TeamMemberPassword } from "@chatbot-ai/shared/admin";
import { hashPassword } from "./admin-accounts";
import { createAdminSession, LOCAL_ADMIN_PASSWORD } from "./admin-session";
import { env } from "./test-chat";

export const ADMIN_ORIGIN = "http://localhost:5174";

/** Puts the models and settings back, because tests in one file share the database. */
export async function resetModels() {
  await env.DB.batch(
    [
      "UPDATE models SET enabled = 0, health = 'untested', fallback_model_id = NULL",
      "UPDATE models SET enabled = 1, health = 'ok' WHERE id IN ('gpt-oss-120b', 'qwen3.8-27b')",
      `UPDATE ai_connection SET mode = 'environment', account_id = NULL, gateway_id = NULL,
         token_encrypted = NULL, token_last4 = NULL, version = version + 1`,
      "DELETE FROM settings",
      "INSERT INTO settings (key, value, updated_at) VALUES ('default_model_id', 'gpt-oss-120b', 1)",
      "DELETE FROM admin_audit",
      "DELETE FROM admin_accounts",
      "DELETE FROM server_logs",
      "DELETE FROM rate_limit",
      "DELETE FROM usage_events",
      "DELETE FROM usage_daily",
      "DELETE FROM user_quotas",
      "UPDATE models SET failures = 0, last_error = NULL, daily_messages = NULL",
    ].map((sql) => env.DB.prepare(sql)),
  );
}

const send = async (session: string, path: string, method: string, body: unknown) =>
  (exports as unknown as { AdminApi: Fetcher }).AdminApi.fetch(`${ADMIN_ORIGIN}/api/admin${path}`, {
    method,
    headers: { Origin: ADMIN_ORIGIN, Cookie: `admin_session=${session}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** What the admin app sends to the AdminApi entrypoint for the built-in owner. */
export const callAdmin = async (path: string, method = "GET", body?: unknown) =>
  send(await createAdminSession(env, LOCAL_ADMIN_PASSWORD), path, method, body);

/** Adds an account with this role and returns what its owner can do with it. */
export async function signInAs(role: AdminRole, username = `the-${role}`) {
  const added = await callAdmin("/team", "POST", {
    username,
    role,
    password: LOCAL_ADMIN_PASSWORD,
  });
  if (added.status !== 201) throw new Error(`Could not add ${username}: ${added.status}`);
  const { member, password } = await added.json<TeamMemberPassword>();
  const session = await createAdminSession(env, hashPassword(password), member.id);
  return {
    id: member.id,
    username,
    password,
    session,
    call: (path: string, method = "GET", body?: unknown) => send(session, path, method, body),
  };
}
