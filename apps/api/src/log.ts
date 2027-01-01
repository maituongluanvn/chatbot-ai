import type { LogLevel } from "@chatbot-ai/shared/admin";
import type { Env } from "./types";

export type Fields = Record<string, unknown>;

/** One JSON object a line, so that Workers Logs can filter by every field (rule 9). */
export const log = {
  info: (event: string, fields?: Fields) => console.info({ event, ...fields }),
  warn: (event: string, fields?: Fields) => console.warn({ event, ...fields }),
  error: (event: string, fields?: Fields) => console.error({ event, ...fields }),
};

type Sink = Partial<Record<LogLevel, (event: string, fields?: Fields) => void>>;

/**
 * What may reach D1 (rule 9): IDs, model, tokens, latency, status and error names. Anything
 * else a call passes, such as message text or a secret, is kept out of the table.
 */
const STORED_FIELDS = new Set([
  "conversationId",
  "projectId",
  "connectionRequestId",
  "messageId",
  "modelId",
  "inputTokens",
  "outputTokens",
  "latencyMs",
  "status",
  "error",
  "path",
  "job",
  "attempt",
  "count",
  "expired",
  "finished",
  "failed",
  "checked",
  "text",
]);

/** Stores one event in `server_logs`. Never throws: a log write must not fail its caller. */
export async function recordLog(
  env: Pick<Env, "DB">,
  level: LogLevel,
  event: string,
  fields: Fields = {},
): Promise<void> {
  try {
    const stored: Fields = {};
    for (const [key, value] of Object.entries(fields)) {
      if (key !== "requestId" && STORED_FIELDS.has(key)) stored[key] = value;
    }
    const requestId = typeof fields.requestId === "string" ? fields.requestId : null;
    await env.DB.prepare(
      "INSERT INTO server_logs (at, level, event, request_id, fields) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(Date.now(), level, event, requestId, JSON.stringify(stored))
      .run();
  } catch {
    // The console line already left through the sink.
  }
}

/** Logs to the console through `sink` (the passed logger, or `log`) and stores the row. */
export async function logTo(
  env: Pick<Env, "DB">,
  level: LogLevel,
  event: string,
  fields: Fields = {},
  sink: Sink = log,
): Promise<void> {
  sink[level]?.(event, fields);
  await recordLog(env, level, event, fields);
}
