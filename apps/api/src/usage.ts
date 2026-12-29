import type { UsageLimits } from "@chatbot-ai/shared/admin";
import { EMBEDDING_MODEL_ID } from "./models";
import type { ModelRow, SettingValues } from "./resolve-model";
import type { Env } from "./types";

type HasDb = Pick<Env, "DB">;

/** Longer than any answer takes. A turn that crashed stops counting after it. */
export const RESERVATION_MS = 15 * 60 * 1000;
const KEEP_EVENTS_MS = 90 * 24 * 60 * 60 * 1000;

/** What a guest may send before they have to sign in, in total. 0 lets no guest start. */
export const DEFAULT_GUEST_MESSAGES = 20;

/** The limits that hold until an admin changes them. Days are in UTC. */
export const usageLimits = (values: SettingValues): UsageLimits => ({
  userDailyMessages: Number(values.user_daily_messages ?? 100),
  userDailyTokens: Number(values.user_daily_tokens ?? 500_000),
  siteDailyCostUsd: Number(values.site_daily_cost_usd ?? 2),
  guestMessages: Number(values.guest_messages ?? DEFAULT_GUEST_MESSAGES),
});

export const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

export interface Tokens {
  input: number;
  output: number;
}

/** A price in dollars for a million tokens is also one in millionths of a dollar for each. */
export const costOf = (
  { inputPrice, outputPrice }: Pick<ModelRow, "inputPrice" | "outputPrice">,
  { input, output }: Tokens,
): number => Math.ceil(input * inputPrice + output * outputPrice);

// Finished answers, plus the reservations of answers that are still running.
const used = (daily: string, open: string, scope: string) =>
  `((SELECT COALESCE(SUM(${daily}), 0) FROM usage_daily d WHERE d.day = ?2 ${scope && `AND d.${scope}`})
    + (SELECT COALESCE(SUM(${open}), 0) FROM usage_events e
       WHERE e.status = 'reserved' AND e.expires_at > ?3 AND e.day = ?2 ${scope && `AND e.${scope}`}))`;

const OWNER = "user_id = c.user_id";
const HAS_MESSAGES = `${used("messages", "1", OWNER)} < COALESCE(q.daily_messages, ?4)`;
// A guest's messages of every day, so that waiting for tomorrow does not help.
const HAS_GUEST_MESSAGES = `(NOT EXISTS (SELECT 1 FROM user u WHERE u.id = c.user_id AND u.is_anonymous = 1)
  OR (SELECT COALESCE(SUM(messages), 0) FROM usage_daily d WHERE d.user_id = c.user_id)
    + (SELECT COUNT(*) FROM usage_events e
       WHERE e.status = 'reserved' AND e.expires_at > ?3 AND e.user_id = c.user_id) < ?10)`;
const HAS_TOKENS = `${used("tokens", "input_tokens + output_tokens", OWNER)} + ?6 + ?7
  <= COALESCE(q.daily_tokens, ?5)`;
const HAS_BUDGET = `${used("cost_micros", "cost_micros", "")} + ?8 <= ?9`;
const OF_CONVERSATION = `FROM conversations c LEFT JOIN user_quotas q ON q.user_id = c.user_id
  WHERE c.id = ?1`;

export interface Reservation {
  requestId: string;
  conversationId: string;
  modelId: string;
  tokens: Tokens;
  costMicros: number;
}

export type ReserveResult = "reserved" | "known" | "guest-limit" | "user-limit" | "site-limit";

/**
 * Checks every limit and reserves the most that an answer may use, in one statement: with a
 * check before the write, parallel chats would all pass it. "known" is a request ID that
 * was used before.
 */
export async function reserveUsage(
  { DB }: HasDb,
  { requestId, conversationId, modelId, tokens, costMicros }: Reservation,
  limits: UsageLimits,
  now = Date.now(),
): Promise<ReserveResult> {
  const values = [
    conversationId,
    dayOf(now),
    now,
    limits.userDailyMessages,
    limits.userDailyTokens,
    tokens.input,
    tokens.output,
    costMicros,
    Math.round(limits.siteDailyCostUsd * 1_000_000),
    limits.guestMessages,
  ];
  const { meta } = await DB.prepare(
    `INSERT INTO usage_events (request_id, kind, user_id, conversation_id, model_id, day, status,
       input_tokens, output_tokens, cost_micros, created_at, expires_at)
     SELECT ?11, 'chat', c.user_id, c.id, ?12, ?2, 'reserved', ?6, ?7, ?8, ?3, ?13
     ${OF_CONVERSATION} AND ${HAS_GUEST_MESSAGES} AND ${HAS_MESSAGES} AND ${HAS_TOKENS}
       AND ${HAS_BUDGET}
     ON CONFLICT (request_id) DO NOTHING`,
  )
    .bind(...values, requestId, modelId, now + RESERVATION_MS)
    .run();
  if (meta.changes > 0) return "reserved";

  // Only for the message to the user: the statement above has already decided.
  const [event, state] = await DB.batch<Record<string, unknown>>([
    DB.prepare("SELECT 1 FROM usage_events WHERE request_id = ?").bind(requestId),
    DB.prepare(
      `SELECT ${HAS_GUEST_MESSAGES} AS guest, ${HAS_MESSAGES} AS messages, ${HAS_TOKENS} AS tokens
       ${OF_CONVERSATION}`,
    ).bind(...values),
  ]);
  if (event.results.length > 0) return "known";
  const row = state.results[0];
  // A guest with messages left who meets another limit learns about that one instead.
  if (row && !row.guest) return "guest-limit";
  return row?.messages && row.tokens ? "site-limit" : "user-limit";
}

export interface Outcome {
  requestId: string;
  modelId: string;
  status: "completed" | "aborted" | "error";
  isFallback: boolean;
  tokens: Tokens;
  costMicros: number;
  latencyMs: number;
  error?: string;
}

// changes() is that of the statement before it in the batch, so a retry adds nothing.
const addToDaily = ({ DB }: HasDb, requestId: string) =>
  DB.prepare(
    `INSERT INTO usage_daily (day, user_id, model_id, messages, failures, tokens, cost_micros)
     SELECT day, user_id, model_id, kind = 'chat' AND status <> 'error', status = 'error',
       input_tokens + output_tokens, cost_micros
     FROM usage_events WHERE request_id = ? AND changes() > 0
     ON CONFLICT (day, user_id, model_id) DO UPDATE SET
       messages = messages + excluded.messages, failures = failures + excluded.failures,
       tokens = tokens + excluded.tokens, cost_micros = cost_micros + excluded.cost_micros`,
  ).bind(requestId);

/** Replaces the reservation with what was used. Safe to repeat. Returns whether it counted. */
export async function settleUsage(env: HasDb, outcome: Outcome): Promise<boolean> {
  const [result] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE usage_events SET status = ?, model_id = ?, is_fallback = ?, input_tokens = ?,
         output_tokens = ?, cost_micros = ?, latency_ms = ?, error = ?
       WHERE request_id = ? AND status IN ('reserved', 'expired')`,
    ).bind(
      outcome.status,
      outcome.modelId,
      Number(outcome.isFallback),
      outcome.tokens.input,
      outcome.tokens.output,
      outcome.costMicros,
      outcome.latencyMs,
      outcome.error ?? null,
      outcome.requestId,
    ),
    addToDaily(env, outcome.requestId),
  ]);
  return result.meta.changes > 0;
}

/** For a request that was refused after its reservation, before any model was called. */
export const releaseUsage = ({ DB }: HasDb, requestId: string) =>
  DB.prepare("DELETE FROM usage_events WHERE request_id = ? AND status = 'reserved'")
    .bind(requestId)
    .run();

/**
 * A call that the app makes itself, such as a title or a memory. It counts as tokens and cost,
 * but not as a message. The kind is one of ours, never a value from outside.
 */
export async function recordAppCall(
  env: HasDb,
  kind: "title" | "memory",
  { requestId, conversationId, modelId, tokens, costMicros }: Reservation,
  latencyMs: number,
  now = Date.now(),
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO usage_events (request_id, kind, user_id, conversation_id, model_id, day, status,
         input_tokens, output_tokens, cost_micros, latency_ms, created_at, expires_at)
       SELECT ?1, '${kind}', user_id, id, ?3, ?4, 'completed', ?5, ?6, ?7, ?8, ?9, ?9
       FROM conversations WHERE id = ?2
       ON CONFLICT (request_id) DO NOTHING`,
    ).bind(
      requestId,
      conversationId,
      modelId,
      dayOf(now),
      tokens.input,
      tokens.output,
      costMicros,
      latencyMs,
      now,
    ),
    addToDaily(env, requestId),
  ]);
}

/** The app's own call for a title. */
export const recordTitle = (
  env: HasDb,
  reservation: Reservation,
  latencyMs: number,
  now = Date.now(),
) => recordAppCall(env, "title", reservation, latencyMs, now);

/** bge-m3 charges $0.0118 for a million input tokens, so the same number in millionths. */
export const embeddingCost = (tokens: number): number => Math.ceil(tokens * 0.0118);

/**
 * An embedding call for the knowledge base. It has no conversation, and it counts as tokens and
 * cost but not as a message.
 */
export async function recordEmbedding(
  env: HasDb,
  { requestId, userId, tokens }: { requestId: string; userId: string; tokens: number },
  latencyMs: number,
  now = Date.now(),
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO usage_events (request_id, kind, user_id, conversation_id, model_id, day, status,
         input_tokens, output_tokens, cost_micros, latency_ms, created_at, expires_at)
       VALUES (?1, 'embedding', ?2, '', ?3, ?4, 'completed', ?5, 0, ?6, ?7, ?8, ?8)
       ON CONFLICT (request_id) DO NOTHING`,
    ).bind(
      requestId,
      userId,
      EMBEDDING_MODEL_ID,
      dayOf(now),
      tokens,
      embeddingCost(tokens),
      latencyMs,
      now,
    ),
    addToDaily(env, requestId),
  ]);
}

/** Marks reservations that no turn came back for, and drops old events. The sums stay. */
export async function cleanUsage({ DB }: HasDb, now = Date.now()): Promise<{ expired: number }> {
  const [expired] = await DB.batch([
    DB.prepare(
      "UPDATE usage_events SET status = 'expired' WHERE status = 'reserved' AND expires_at <= ?",
    ).bind(now),
    DB.prepare("DELETE FROM usage_events WHERE created_at < ?").bind(now - KEEP_EVENTS_MS),
  ]);
  return { expired: expired.meta.changes };
}
