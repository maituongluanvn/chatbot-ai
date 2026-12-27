import type { Env } from "./types";

/** Keeps one user from filling the storage. */
export const MAX_UPLOADS_A_DAY = 100;

/**
 * Counts this attempt and says whether it is allowed. Parallel attempts all count. A refused
 * one writes nothing, so that repeating it does not use up the database's daily writes.
 */
export async function isWithinRate(
  { DB }: Pick<Env, "DB">,
  key: string,
  max: number,
  windowMs: number,
  now = Date.now(),
): Promise<boolean> {
  const row = await DB.prepare(
    `INSERT INTO rate_limit (id, key, count, last_request) VALUES (?1, ?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN last_request <= ?3 THEN 1 ELSE count + 1 END,
       last_request = CASE WHEN last_request <= ?3 THEN ?2 ELSE last_request END
     WHERE last_request <= ?3 OR count < ?4
     RETURNING count`,
  )
    .bind(key, now, now - windowMs, max)
    .first<{ count: number }>();
  return row !== null;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const mayUpload = async (env: Pick<Env, "DB">, userId: string) =>
  (await isWithinRate(env, `upload:${userId}`, 30, MINUTE_MS)) &&
  (await isWithinRate(env, `upload-day:${userId}`, MAX_UPLOADS_A_DAY, DAY_MS));

export const mayCreate = async (env: Pick<Env, "DB">, userId: string) =>
  (await isWithinRate(env, `create:${userId}`, 30, MINUTE_MS)) &&
  (await isWithinRate(env, `create-day:${userId}`, 300, DAY_MS));

export const maySend = (env: Pick<Env, "DB">, userId: string) =>
  isWithinRate(env, `message:${userId}`, 20, MINUTE_MS);

export const mayExport = (env: Pick<Env, "DB">, userId: string) =>
  isWithinRate(env, `export:${userId}`, 5, 60 * MINUTE_MS);

/** Better Auth and the limits above never remove their rows. No window is longer than a day. */
export const clearOldRates = ({ DB }: Pick<Env, "DB">, now = Date.now()) =>
  DB.prepare("DELETE FROM rate_limit WHERE last_request < ?")
    .bind(now - 2 * DAY_MS)
    .run();
