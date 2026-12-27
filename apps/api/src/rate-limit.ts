import type { Env } from "./types";

/** Counts this attempt and says whether it is allowed. Parallel attempts all count. */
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
     RETURNING count`,
  )
    .bind(key, now, now - windowMs)
    .first<{ count: number }>();
  return row !== null && row.count <= max;
}

const MINUTE_MS = 60_000;

export const mayUpload = (env: Pick<Env, "DB">, userId: string) =>
  isWithinRate(env, `upload:${userId}`, 30, MINUTE_MS);

export const maySend = (env: Pick<Env, "DB">, userId: string) =>
  isWithinRate(env, `message:${userId}`, 20, MINUTE_MS);

export const mayExport = (env: Pick<Env, "DB">, userId: string) =>
  isWithinRate(env, `export:${userId}`, 5, 60 * MINUTE_MS);

/** Better Auth and the limits above never remove their rows. No window is longer than a day. */
export const clearOldRates = ({ DB }: Pick<Env, "DB">, now = Date.now()) =>
  DB.prepare("DELETE FROM rate_limit WHERE last_request < ?")
    .bind(now - 2 * 24 * 60 * MINUTE_MS)
    .run();
