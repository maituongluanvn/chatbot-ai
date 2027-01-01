import { log, recordLog } from "./log";
import type { Env } from "./types";

const TIMEOUT_MS = 10_000;

/**
 * Tells the admin about a problem. It is always in the logs, and goes to ALERT_WEBHOOK_URL
 * when that is set. Returns whether the webhook took it. The text holds no message text.
 */
export async function sendAlert(
  { ALERT_WEBHOOK_URL, DB }: Pick<Env, "ALERT_WEBHOOK_URL"> & Partial<Pick<Env, "DB">>,
  text: string,
): Promise<boolean> {
  log.error("alert", { text });
  if (DB) await recordLog({ DB }, "error", "alert", { text });
  if (!ALERT_WEBHOOK_URL) return false;
  try {
    const response = await fetch(ALERT_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Slack reads "text" and Discord reads "content".
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      log.error("alert.failed", { status: response.status });
      if (DB) await recordLog({ DB }, "error", "alert.failed", { status: response.status });
    }
    return response.ok;
  } catch (error) {
    // The message of a fetch error can hold the address, which is a secret.
    const fields = { error: error instanceof Error ? error.name : typeof error };
    log.error("alert.failed", fields);
    if (DB) await recordLog({ DB }, "error", "alert.failed", fields);
    return false;
  }
}
