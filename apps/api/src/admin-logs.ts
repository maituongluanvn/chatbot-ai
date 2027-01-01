import { serverLogs } from "@chatbot-ai/db/schema";
import type { LogRange, LogsPage, LogsQuery } from "@chatbot-ai/shared/admin";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import type { Db } from "./resolve-model";
import { DAY_MS } from "./time";
import type { Env } from "./types";

const RANGE_MS: Record<LogRange, number> = {
  "1h": 60 * 60 * 1000,
  "24h": DAY_MS,
  "7d": 7 * DAY_MS,
  "30d": 30 * DAY_MS,
};

export const LOG_RETENTION_MS = 30 * DAY_MS;

const parseFields = (text: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

export async function listLogs(db: Db, query: LogsQuery, now = Date.now()): Promise<LogsPage> {
  const rows = await db
    .select()
    .from(serverLogs)
    .where(
      and(
        gte(serverLogs.at, new Date(now - RANGE_MS[query.range])),
        query.level ? eq(serverLogs.level, query.level) : undefined,
        query.event ? eq(serverLogs.event, query.event) : undefined,
        query.request ? eq(serverLogs.requestId, query.request) : undefined,
        query.before ? lt(serverLogs.id, query.before) : undefined,
      ),
    )
    .orderBy(desc(serverLogs.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  return {
    entries: page.map((row) => ({
      id: row.id,
      at: row.at.getTime(),
      level: row.level,
      event: row.event,
      requestId: row.requestId,
      fields: parseFields(row.fields),
    })),
    nextBefore: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/** Drops rows older than 30 days. The sums stay in the other tables. */
export async function cleanLogs(
  { DB }: Pick<Env, "DB">,
  now = Date.now(),
): Promise<{ count: number }> {
  const result = await DB.prepare("DELETE FROM server_logs WHERE at < ?")
    .bind(now - LOG_RETENTION_MS)
    .run();
  return { count: result.meta.changes };
}
