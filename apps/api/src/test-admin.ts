import { exports } from "cloudflare:workers";
import { LOCAL_ADMIN } from "./local-admin";
import { env } from "./test-chat";

export const ADMIN_ORIGIN = "http://localhost:5174";

/** Puts the models and settings back, because tests in one file share the database. */
export async function resetModels() {
  await env.DB.batch(
    [
      `INSERT OR IGNORE INTO user (id, name, email, email_verified, role)
       VALUES ('${LOCAL_ADMIN.id}', 'Local admin', '${LOCAL_ADMIN.email}', 1, 'admin')`,
      "UPDATE models SET enabled = 0, health = 'untested', fallback_model_id = NULL",
      "UPDATE models SET enabled = 1, health = 'ok' WHERE id IN ('gpt-oss-120b', 'qwen3.8-27b')",
      "DELETE FROM settings",
      "INSERT INTO settings (key, value, updated_at) VALUES ('default_model_id', 'gpt-oss-120b', 1)",
      "DELETE FROM admin_audit",
    ].map((sql) => env.DB.prepare(sql)),
  );
}

/** What the admin app sends: a request to the AdminApi entrypoint, as the local admin. */
export const callAdmin = (path: string, method = "GET", body?: unknown) =>
  (exports as unknown as { AdminApi: Fetcher }).AdminApi.fetch(`${ADMIN_ORIGIN}/api/admin${path}`, {
    method,
    headers: { Origin: ADMIN_ORIGIN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
