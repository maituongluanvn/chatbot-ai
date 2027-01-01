import type { UserUsage } from "@chatbot-ai/shared/schemas";
import { type Db, loadModels } from "./resolve-model";
import { DAY_MS } from "./time";
import type { Env } from "./types";
import { dayOf, usageLimits } from "./usage";

const DAYS = 30;
const MONTHS = 12;

type Sums = { messages: number; tokens: number; costUsd: number };
const NOTHING: Sums = { messages: 0, tokens: 0, costUsd: 0 };

const SUMS = `SUM(u.messages) AS messages, SUM(u.tokens) AS tokens,
  SUM(u.cost_micros) / 1e6 AS costUsd`;

/** The first day of the month `back` months before the one of `now`, in UTC. */
const firstDayOf = (now: number, back: number) => {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1));
};

/**
 * The finished usage of one user, from `usage_daily`. The user ID comes from the session only, so
 * nobody can ask for another user's numbers.
 */
export async function getUserUsage(
  { DB }: Pick<Env, "DB">,
  db: Db,
  userId: string,
  now = Date.now(),
): Promise<UserUsage> {
  const today = dayOf(now);
  const thisMonth = today.slice(0, 7);
  const firstMonth = firstDayOf(now, MONTHS - 1)
    .toISOString()
    .slice(0, 10);
  const firstDay = dayOf(now - (DAYS - 1) * DAY_MS);

  const [byDay, byMonthRows, byModel, quota, byModelToday, guestRow, guestMessages] =
    await DB.batch<Record<string, unknown>>([
      DB.prepare(
        `SELECT u.day AS day, ${SUMS} FROM usage_daily u
       WHERE u.user_id = ? AND u.day >= ? GROUP BY u.day`,
      ).bind(userId, firstDay),
      DB.prepare(
        `SELECT substr(u.day, 1, 7) AS month, ${SUMS} FROM usage_daily u
       WHERE u.user_id = ? AND u.day >= ? GROUP BY month`,
      ).bind(userId, firstMonth),
      DB.prepare(
        `SELECT u.model_id AS id, COALESCE(m.label, u.model_id) AS label, ${SUMS}
       FROM usage_daily u LEFT JOIN models m ON m.id = u.model_id
       WHERE u.user_id = ? AND u.day >= ? GROUP BY u.model_id
       ORDER BY costUsd DESC, tokens DESC, u.model_id`,
      ).bind(userId, `${thisMonth}-01`),
      DB.prepare("SELECT daily_messages, daily_tokens FROM user_quotas WHERE user_id = ?").bind(
        userId,
      ),
      DB.prepare(
        `SELECT model_id AS id, SUM(messages) AS messages FROM usage_daily
       WHERE user_id = ? AND day = ? GROUP BY model_id`,
      ).bind(userId, today),
      DB.prepare("SELECT is_anonymous FROM user WHERE id = ?").bind(userId),
      DB.prepare(
        "SELECT COALESCE(SUM(messages), 0) AS messages FROM usage_daily WHERE user_id = ?",
      ).bind(userId),
    ]);

  const sumsOf = new Map(
    (byDay.results as unknown as (Sums & { day: string })[]).map(({ day, ...sums }) => [day, sums]),
  );
  const days = Array.from({ length: DAYS }, (_, index) => {
    const day = dayOf(now - (DAYS - 1 - index) * DAY_MS);
    return { day, ...(sumsOf.get(day) ?? NOTHING) };
  });

  const byMonth = new Map(
    (byMonthRows.results as unknown as (Sums & { month: string })[]).map(({ month, ...sums }) => [
      month,
      sums,
    ]),
  );
  const months = Array.from({ length: MONTHS }, (_, index) => {
    const month = firstDayOf(now, MONTHS - 1 - index)
      .toISOString()
      .slice(0, 7);
    return { month, ...(byMonth.get(month) ?? NOTHING) };
  });

  const own = quota.results[0] as { daily_messages: number | null; daily_tokens: number | null };
  const { rows, settings } = await loadModels(db);
  const standard = usageLimits(settings);
  const todayByModel = new Map(
    (byModelToday.results as unknown as { id: string; messages: number }[]).map(
      ({ id, messages }) => [id, messages],
    ),
  );
  const isGuest =
    Number((guestRow.results[0] as { is_anonymous?: number } | undefined)?.is_anonymous) === 1;

  return {
    today: { day: today, ...(sumsOf.get(today) ?? NOTHING) },
    month: { month: thisMonth, ...(byMonth.get(thisMonth) ?? NOTHING) },
    limits: {
      dailyMessages: own?.daily_messages ?? standard.userDailyMessages,
      dailyTokens: own?.daily_tokens ?? standard.userDailyTokens,
      guestMessages: standard.guestMessages,
    },
    guestMessagesUsed: isGuest
      ? Number((guestMessages.results[0] as { messages?: number } | undefined)?.messages ?? 0)
      : 0,
    days,
    months,
    models: byModel.results as unknown as UserUsage["models"],
    modelsToday: rows
      .filter(({ enabled }) => enabled)
      .map(({ id, label, dailyMessages }) => ({
        id,
        label,
        messages: todayByModel.get(id) ?? 0,
        limit: dailyMessages,
      })),
  };
}
