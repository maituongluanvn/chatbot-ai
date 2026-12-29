import { streamText } from "ai";
import {
  codeOf,
  describeError,
  getModel,
  type ModelChoice,
  type ModelConnection,
  statusOf,
} from "./models";

const TIMEOUT_MS = 30_000;
// Enough for a model that reasons before it answers.
const OUTPUT_TOKENS = 1024;

export interface Probe {
  startedAt: number;
  latencyMs: number;
  /** Null when the model answered. */
  failure: string | null;
  /** The HTTP status of the failure, when there was one. */
  status?: number;
  /** Cloudflare's own code for the failure, when there was one. */
  code?: number;
}

/** Asks the model itself for a short answer, with no fallback that could hide a failure. */
export async function probeModel(
  connection: ModelConnection,
  model: ModelChoice & { maxOutputTokens: number },
  createModel: typeof getModel = getModel,
): Promise<Probe> {
  const startedAt = Date.now();
  let failure: string | null = null;
  let status: number | undefined;
  let code: number | undefined;
  const fail = (error: unknown) => {
    failure ??= describeError(error);
    status ??= statusOf(error);
    code ??= codeOf(error);
  };
  try {
    const result = streamText({
      model: createModel(connection, model),
      prompt: "Reply with one short word.",
      maxOutputTokens: Math.min(OUTPUT_TOKENS, model.maxOutputTokens),
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      onError: ({ error }) => fail(error),
    });
    let text = "";
    for await (const delta of result.textStream) text += delta;
    if (!text.trim()) failure ??= "The model sent no text";
  } catch (error) {
    fail(error);
  }
  return { startedAt, latencyMs: Date.now() - startedAt, failure, status, code };
}
