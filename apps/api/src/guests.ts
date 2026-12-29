import { removalOf, removeUser } from "./account";
import { clearConversations } from "./conversations";
import { clearKnowledgeBases } from "./knowledge";
import { clearProjects } from "./projects";
import { isWithinRate } from "./rate-limit";
import type { Db } from "./resolve-model";
import type { Env } from "./types";

/** New guests from one address a day, so clearing cookies does not start the count again. */
export const GUESTS_PER_ADDRESS_A_DAY = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One key for everyone behind an address. An IPv6 user usually holds a whole /64, so the key
 * is that network: otherwise each new address would be a new guest.
 */
export function addressKey(ip: string | null | undefined): string {
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = ip.includes("::")
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "unknown"]);

/**
 * Counts this attempt. A refused one writes nothing. On a local Worker everyone is this
 * machine, so only the addresses that tests choose count there. Cloudflare sets the header
 * of a deployed one, which never sees these.
 */
export function mayStartGuest(env: Pick<Env, "DB" | "ENVIRONMENT">, ip: string | null | undefined) {
  const key = addressKey(ip);
  if (env.ENVIRONMENT === "local" && LOOPBACK.has(key)) return Promise.resolve(true);
  return isWithinRate(env, `guest:${key}`, GUESTS_PER_ADDRESS_A_DAY, DAY_MS);
}

/**
 * A guest signed in: their chats, files and usage become the account's, and the guest is
 * removed, in one batch. Nothing is left behind half moved.
 */
export async function moveGuest(
  { DB }: Pick<Env, "DB">,
  guestId: string,
  userId: string,
): Promise<void> {
  // D1 wants exactly as many values as the statement has.
  const run = (sql: string) =>
    sql.includes("?2") ? DB.prepare(sql).bind(guestId, userId) : DB.prepare(sql).bind(guestId);
  await DB.batch([
    run("UPDATE conversations SET user_id = ?2 WHERE user_id = ?1"),
    run("UPDATE files SET user_id = ?2 WHERE user_id = ?1"),
    run(
      `INSERT INTO usage_daily (day, user_id, model_id, messages, failures, tokens, cost_micros)
       SELECT day, ?2, model_id, messages, failures, tokens, cost_micros
       FROM usage_daily WHERE user_id = ?1
       ON CONFLICT (day, user_id, model_id) DO UPDATE SET
         messages = messages + excluded.messages, failures = failures + excluded.failures,
         tokens = tokens + excluded.tokens, cost_micros = cost_micros + excluded.cost_micros`,
    ),
    run("DELETE FROM usage_daily WHERE user_id = ?1"),
    run("UPDATE usage_events SET user_id = ?2 WHERE user_id = ?1"),
    // What is left is the guest itself.
    ...removalOf({ DB }, guestId),
  ]);
}

/** At most this many in one run, to stay within the Worker's limits. The next day goes on. */
const GUESTS_A_RUN = 50;

/**
 * Guests whose sessions have all ended can never come back, so their chats would stay
 * forever. Removes them like a deleted account.
 */
export async function removeIdleGuests(
  db: Db,
  env: Env,
  now = Date.now(),
): Promise<{ count: number }> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM user WHERE is_anonymous = 1 AND NOT EXISTS (
       SELECT 1 FROM session WHERE session.user_id = user.id AND expires_at > ?1
     ) LIMIT ?2`,
  )
    .bind(now, GUESTS_A_RUN)
    .all<{ id: string }>();
  for (const { id } of results) {
    const removed = await removeUser(env, id);
    await clearConversations(db, env, removed.conversations);
    await clearProjects(db, env, removed.projects);
    await clearKnowledgeBases(db, env, removed.knowledgeBases);
  }
  return { count: results.length };
}
