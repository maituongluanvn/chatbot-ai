import type { UsageGroup, UsageReport } from "@chatbot-ai/shared/admin";
import { type Db, loadModels } from "./resolve-model";
import type { Env } from "./types";
import { dayOf, usageLimits } from "./usage";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOP_USERS = 10;

const SUMS = `SUM(u.messages) AS messages, SUM(u.failures) AS failures, SUM(u.tokens) AS tokens,
  SUM(u.cost_micros) / 1e6 AS costUsd`;

type Sums = Omit<UsageGroup, "id" | "label">;
const NOTHING: Sums = { messages: 0, failures: 0, tokens: 0, costUsd: 0 };

/** Sums by day, model and user. The last day is today, in UTC. */
export async function getUsageReport(
  { DB }: Pick<Env, "DB">,
  db: Db,
  days: number,
  now = Date.now(),
): Promise<UsageReport> {
  const range = Array.from({ length: days }, (_, index) =>
    dayOf(now - (days - 1 - index) * DAY_MS),
  );
  const [first] = range;
  const today = dayOf(now);
  const [byDay, byModel, byUser, open] = await DB.batch<Record<string, unknown>>([
    DB.prepare(`SELECT day, ${SUMS} FROM usage_daily u WHERE day >= ? GROUP BY day`).bind(first),
    DB.prepare(
      `SELECT u.model_id AS id, COALESCE(m.label, u.model_id) AS label, ${SUMS}
       FROM usage_daily u LEFT JOIN models m ON m.id = u.model_id
       WHERE day >= ? GROUP BY u.model_id ORDER BY costUsd DESC, messages DESC`,
    ).bind(first),
    DB.prepare(
      `SELECT u.user_id AS id, COALESCE(user.name, 'Deleted user') AS label, ${SUMS},
         COUNT(*) OVER () AS count
       FROM usage_daily u LEFT JOIN user ON user.id = u.user_id
       WHERE day >= ? GROUP BY u.user_id ORDER BY costUsd DESC, messages DESC LIMIT ?`,
    ).bind(first, TOP_USERS),
    DB.prepare(
      `SELECT COALESCE(SUM(cost_micros), 0) / 1e6 AS usd FROM usage_events
       WHERE status = 'reserved' AND expires_at > ? AND day = ?`,
    ).bind(now, today),
  ]);

  const sums = new Map(
    (byDay.results as unknown as (Sums & { day: string })[]).map((r) => [r.day, r]),
  );
  const list = range.map((day) => ({ ...NOTHING, ...sums.get(day), day }));
  const top = byUser.results as unknown as (UsageGroup & { count: number })[];
  const users = top.map(({ count: _, ...group }) => group);
  const rest = (key: keyof Sums) =>
    list.reduce((sum, row) => sum + row[key], 0) - users.reduce((sum, row) => sum + row[key], 0);

  return {
    days: list,
    models: byModel.results as unknown as UsageGroup[],
    users,
    otherUsers: {
      count: Math.max(0, (top[0]?.count ?? 0) - users.length),
      messages: rest("messages"),
      failures: rest("failures"),
      tokens: rest("tokens"),
      costUsd: Math.max(0, rest("costUsd")),
    },
    today: {
      costUsd: sums.get(today)?.costUsd ?? 0,
      reservedUsd: (open.results[0] as { usd: number }).usd,
      limitUsd: usageLimits((await loadModels(db)).settings).siteDailyCostUsd,
    },
  };
}

/** The same sums without names, for a role that may not see the users. */
export function hideUsers({ users, otherUsers, ...report }: UsageReport): UsageReport {
  const all = { ...otherUsers, count: otherUsers.count + users.length };
  for (const { messages, failures, tokens, costUsd } of users) {
    all.messages += messages;
    all.failures += failures;
    all.tokens += tokens;
    all.costUsd += costUsd;
  }
  return { ...report, users: [], otherUsers: all };
}
