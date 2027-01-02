import {
  type AdminMe,
  type AdminUser,
  type AdminUserPage,
  type AdminUserPassword,
  type CreateUser,
  can,
  type UpdateUser,
  type UserKind,
} from "@chatbot-ai/shared/admin";
import { createPassword, hashPassword } from "./admin-accounts";
import { AdminRuleError, writeWithAudit } from "./admin-models";
import type { Env } from "./types";
import { dayOf } from "./usage";

type HasDb = Pick<Env, "DB">;

const notFound = () => new AdminRuleError("This user does not exist.", 404);

// ?1 is the time and ?2 the day.
const SELECT_USERS = `SELECT u.id, u.name, u.email, u.username, u.created_at,
    COALESCE(u.role, 'user') AS role,
    COALESCE(u.is_anonymous, 0) AS is_guest,
    COALESCE(u.banned, 0) = 1 AND (u.ban_expires IS NULL OR u.ban_expires > ?1) AS is_banned,
    (SELECT COUNT(*) FROM session s WHERE s.user_id = u.id AND s.expires_at > ?1) AS sessions,
    q.daily_messages, q.daily_tokens,
    (SELECT COALESCE(SUM(messages), 0) FROM usage_daily d
      WHERE d.day = ?2 AND d.user_id = u.id) AS messages_today,
    (SELECT COALESCE(SUM(tokens), 0) FROM usage_daily d
      WHERE d.day = ?2 AND d.user_id = u.id) AS tokens_today
  FROM user u LEFT JOIN user_quotas q ON q.user_id = u.id`;

interface UserRow {
  id: string;
  name: string;
  email: string;
  username: string | null;
  created_at: number;
  role: string;
  is_guest: number;
  is_banned: number;
  sessions: number;
  daily_messages: number | null;
  daily_tokens: number | null;
  messages_today: number;
  tokens_today: number;
}

const toAdminUser = (row: UserRow): AdminUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  username: row.username,
  role: row.role === "admin" ? "admin" : "user",
  isGuest: row.is_guest === 1,
  isBanned: row.is_banned === 1,
  createdAt: row.created_at,
  sessions: row.sessions,
  dailyMessages: row.daily_messages,
  dailyTokens: row.daily_tokens,
  messagesToday: row.messages_today,
  tokensToday: row.tokens_today,
});

/** In the order of their IDs, which is stable while users sign up. */
/** "all" keeps every user; the others keep one side of the guest flag. */
const KIND_FILTER: Record<UserKind, string> = {
  all: "",
  accounts: " AND COALESCE(u.is_anonymous, 0) = 0",
  guests: " AND COALESCE(u.is_anonymous, 0) = 1",
};

export async function listUsers(
  { DB }: HasDb,
  {
    search,
    after = "",
    limit,
    kind = "all",
  }: { search: string; after?: string; limit: number; kind?: UserKind },
  now = Date.now(),
): Promise<AdminUserPage> {
  const { results } = await DB.prepare(
    `${SELECT_USERS}
     WHERE u.id > ?3 AND (instr(lower(u.name), ?4) > 0 OR instr(lower(u.email), ?4) > 0)
       ${KIND_FILTER[kind]}
     ORDER BY u.id LIMIT ?5`,
  )
    .bind(now, dayOf(now), after, search.toLowerCase(), limit + 1)
    .all<UserRow>();
  const users = results.slice(0, limit).map(toAdminUser);
  return { users, nextAfter: results.length > limit ? (users.at(-1)?.id ?? null) : null };
}

async function getUser({ DB }: HasDb, id: string, now = Date.now()): Promise<AdminUser> {
  const row = await DB.prepare(`${SELECT_USERS} WHERE u.id = ?3`)
    .bind(now, dayOf(now), id)
    .first<UserRow>();
  if (!row) throw notFound();
  return toAdminUser(row);
}

// Holds inside the write itself, so two admins cannot remove each other at the same time.
const KEEPS_AN_ADMIN = `(COALESCE(role, 'user') <> 'admin' OR EXISTS (
  SELECT 1 FROM user other WHERE other.role = 'admin' AND other.id <> user.id
    AND COALESCE(other.banned, 0) = 0))`;

/** ?4 is 1 when the actor may suspend a user who has the admin role. */
const MAY_SUSPEND = "(?4 = 1 OR COALESCE(role, 'user') <> 'admin')";

function checkSuspend(actor: AdminMe, { role }: AdminUser): void {
  if (role === "admin" && !can(actor.role, "users.edit")) {
    throw new AdminRuleError("Your role cannot do this to a user with the admin role.", 403);
  }
}

export async function updateUser(
  env: HasDb,
  actor: AdminMe,
  id: string,
  input: UpdateUser,
): Promise<AdminUser> {
  const { DB } = env;
  const current = await getUser(env, id);
  const keys = Object.keys(input) as (keyof AdminUser)[];
  const change = {
    actor: actor.username,
    target: id,
    before: Object.fromEntries(keys.map((key) => [key, current[key]])),
    after: input,
  };
  const now = Date.now();
  let isWritten: boolean;

  if ("isBanned" in input) {
    const { isBanned } = input;
    checkSuspend(actor, current);
    isWritten = await writeWithAudit(
      env,
      DB.prepare(
        `UPDATE user SET banned = ?1, ban_reason = NULL, ban_expires = NULL, updated_at = ?2
         WHERE id = ?3 AND ${MAY_SUSPEND} AND (?1 = 0 OR ${KEEPS_AN_ADMIN})`,
      ).bind(Number(isBanned), now, id, Number(can(actor.role, "users.edit"))),
      { ...change, action: isBanned ? "user.ban" : "user.unban" },
      [
        DB.prepare(
          `DELETE FROM session WHERE user_id = ?1
             AND EXISTS (SELECT 1 FROM user WHERE id = ?1 AND banned = 1)`,
        ).bind(id),
      ],
    );
  } else if ("role" in input) {
    isWritten = await writeWithAudit(
      env,
      DB.prepare(
        `UPDATE user SET role = ?1, updated_at = ?2
         WHERE id = ?3 AND (?1 = 'admin' OR ${KEEPS_AN_ADMIN})
           AND (?1 = 'user' OR COALESCE(is_anonymous, 0) = 0)`,
      ).bind(input.role, now, id),
      { ...change, action: "user.role" },
    );
  } else {
    isWritten = await writeWithAudit(
      env,
      DB.prepare(
        `INSERT INTO user_quotas (user_id, daily_messages, daily_tokens)
         SELECT id, ?2, ?3 FROM user WHERE id = ?1
         ON CONFLICT (user_id) DO UPDATE SET daily_messages = excluded.daily_messages,
           daily_tokens = excluded.daily_tokens`,
      ).bind(id, input.dailyMessages, input.dailyTokens),
      { ...change, action: "user.quota" },
    );
  }
  if (!isWritten) {
    // The rules live in the SQL above; this only tells the admin which one stopped the write.
    if ("role" in input && input.role === "admin" && current.isGuest) {
      throw new AdminRuleError("A guest cannot be an admin.");
    }
    throw new AdminRuleError("This is the last admin. Make someone else an admin first.");
  }
  return getUser(env, id);
}

/** Signs the user out everywhere. An open chat stops working with their next message. */
export async function revokeSessions(env: HasDb, actor: AdminMe, id: string): Promise<AdminUser> {
  const current = await getUser(env, id);
  checkSuspend(actor, current);
  await writeWithAudit(env, env.DB.prepare("DELETE FROM session WHERE user_id = ?").bind(id), {
    actor: actor.username,
    action: "user.sign-out",
    target: id,
    before: { sessions: current.sessions },
    after: { sessions: 0 },
  });
  return getUser(env, id);
}

/** The account is in the chat app only. Nothing here opens the admin site. */
export async function createUser(
  env: HasDb,
  actor: AdminMe,
  { username }: CreateUser,
): Promise<AdminUserPassword> {
  const { DB } = env;
  const id = crypto.randomUUID();
  const password = createPassword();
  const now = Date.now();
  const isMade = await writeWithAudit(
    env,
    // Better Auth wants an address. This one can never receive mail.
    DB.prepare(
      `INSERT INTO user (id, name, email, username, display_username, created_at, updated_at)
       VALUES (?1, ?2, ?2 || '@account.invalid', ?2, ?2, ?3, ?3) ON CONFLICT DO NOTHING`,
    ).bind(id, username, now),
    { actor: actor.username, action: "user.create", target: id, after: { username } },
    [
      // Matches nothing when the name was taken, as no user has this ID then.
      DB.prepare(
        `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
         SELECT ?1, id, 'credential', id, ?2, ?3, ?3 FROM user WHERE id = ?4`,
      ).bind(crypto.randomUUID(), hashPassword(password), now, id),
    ],
  );
  if (!isMade) throw new AdminRuleError("This username is taken.");
  return { user: await getUser(env, id), password };
}

/** Only for an account with a password. Every session made with the old one ends. */
export async function resetUserPassword(
  env: HasDb,
  actor: AdminMe,
  id: string,
): Promise<AdminUserPassword> {
  const { DB } = env;
  const password = createPassword();
  const isChanged = await writeWithAudit(
    env,
    DB.prepare(
      `UPDATE account SET password = ?1, updated_at = ?2
       WHERE user_id = ?3 AND provider_id = 'credential'`,
    ).bind(hashPassword(password), Date.now(), id),
    { actor: actor.username, action: "user.password", target: id },
    [
      DB.prepare(
        `DELETE FROM session WHERE user_id = ?1
           AND EXISTS (SELECT 1 FROM account WHERE user_id = ?1 AND provider_id = 'credential')`,
      ).bind(id),
    ],
  );
  if (!isChanged) throw new AdminRuleError("This user has no password to replace.", 404);
  return { user: await getUser(env, id), password };
}
