import type {
  EmbeddingModelV4,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";
import { CloudflareAIError, createAI } from "agents/models/ai-sdk";
import { APICallError, RetryError } from "ai";
import type { Env } from "./types";

type ModelEnv = Pick<
  Env,
  "AI" | "AI_ACCOUNT_ID" | "AI_API_TOKEN" | "AI_GATEWAY_ID" | "ENVIRONMENT"
>;

/** Stored before M2 for a conversation that has no model of its own. */
export const DEFAULT_MODEL_ID = "default";

/** The part of a row in the models table that a model call needs. */
export interface ModelChoice {
  providerModelId: string;
  /** Null sends nothing. "none" turns reasoning off. */
  reasoningEffort: "none" | "low" | "medium" | "high" | null;
}

const MOCK_WORD_DELAY_MS = 20;

const finishReason = { unified: "stop", raw: "stop" } as const;

const mockUsage: LanguageModelV4Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};

const mockRespond = ({ prompt }: LanguageModelV4CallOptions): string => {
  const lastUserMessage = prompt.findLast((message) => message.role === "user");
  const text = lastUserMessage?.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
  return `Mock response to: ${text ?? ""}`;
};

/**
 * Repeats the prompt word by word, so a long prompt gives a long, slow answer. It reasons
 * first when the prompt asks it to "think". Only titles are generated without a stream.
 */
export const getMockModel = (providerModelId: string): LanguageModelV4 => ({
  specificationVersion: "v4",
  provider: "mock",
  modelId: `mock:${providerModelId}`,
  supportedUrls: {},
  async doGenerate(options) {
    // The mock names conversations, and saves one fact for a project. The prompt arrives as a
    // list of messages, so look at all of it.
    const prompt = JSON.stringify(options.prompt ?? "");
    const text = /write a title/i.test(prompt)
      ? "Mock title"
      : /list the facts/i.test(prompt)
        ? "Mock fact from the chat."
        : "NONE";
    return {
      content: [{ type: "text", text }],
      finishReason,
      usage: mockUsage,
      warnings: [],
    };
  },
  async doStream(options) {
    const answer = mockRespond(options);
    const words = answer.match(/\s*\S+\s*$|\s*\S+/g) ?? [];
    const parts: LanguageModelV4StreamPart[] = [
      { type: "stream-start", warnings: [] },
      ...(/\bthink\b/i.test(answer)
        ? ([
            { type: "reasoning-start", id: "r" },
            { type: "reasoning-delta", id: "r", delta: "Mock reasoning" },
            { type: "reasoning-end", id: "r" },
          ] as const)
        : []),
      { type: "text-start", id: "0" },
      ...words.map((delta) => ({ type: "text-delta", id: "0", delta }) as const),
      { type: "text-end", id: "0" },
      { type: "finish", finishReason, usage: mockUsage },
    ];
    return {
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        async pull(controller) {
          options.abortSignal?.throwIfAborted();
          const part = parts.shift();
          if (!part) return controller.close();
          if (part.type === "text-delta") {
            await new Promise((resolve) => setTimeout(resolve, MOCK_WORD_DELAY_MS));
          }
          controller.enqueue(part);
        },
      }),
    };
  },
});

/** The model is not configured. The message names settings, never their values. */
export class ModelSetupError extends Error {
  override name = "ModelSetupError";
}

// AI SDK errors carry the full prompt, so keep only the name, the HTTP status and
// Cloudflare's own error code.
export const describeError = (error: unknown): string => {
  if (!(error instanceof Error)) return typeof error;
  if (error instanceof ModelSetupError) return `${error.name}: ${error.message}`;
  if (RetryError.isInstance(error) && error.lastError) return describeError(error.lastError);
  const status = APICallError.isInstance(error) ? error.statusCode : undefined;
  const code = codeOf(error);
  return [error.name, status, code && `code ${code}`].filter(Boolean).join(" ");
};

/** Cloudflare's own error code. The AI binding and the REST API name the field differently. */
export const codeOf = (error: unknown): number | undefined => {
  if (RetryError.isInstance(error)) return codeOf(error.lastError);
  if (!(error instanceof CloudflareAIError)) return undefined;
  const data = error.data as { internalCode?: unknown; code?: unknown } | undefined;
  const code = data?.internalCode ?? data?.code;
  return typeof code === "number" ? code : undefined;
};

/** The HTTP status that a model call failed with. */
export const statusOf = (error: unknown): number | undefined => {
  if (RetryError.isInstance(error)) return statusOf(error.lastError);
  return APICallError.isInstance(error) ? error.statusCode : undefined;
};

/** What the user reads when an answer fails. */
export const explainFailure = (error: unknown): string => {
  const status = statusOf(error);
  if (status === 429) return "The model is busy. Please try again in a few minutes.";
  if (status !== undefined && (status >= 500 || [401, 403, 404, 410].includes(status))) {
    return "This model is not available now. Choose another model, or try again later.";
  }
  return "The model could not answer. Please try again.";
};

/** Cloudflare must keep no copy of a prompt or an answer, and a chat is never cached. */
export const PRIVATE_CALL = { collectLog: false, skipCache: true } as const;

/** The model that turns a document's passages into vectors. Fixed, not an admin's choice. */
export const EMBEDDING_MODEL_ID = "@cf/baai/bge-m3";
/** bge-m3 returns 1,024 numbers for each passage. */
export const EMBEDDING_DIMENSIONS = 1_024;

/**
 * A mock that turns words into dimensions, so two texts that share words point the same way.
 * The tests need a search that finds the passage that mentions the question's words.
 */
const mockVector = (text: string): number[] => {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < word.length; index++) {
      hash = Math.imul(hash ^ word.charCodeAt(index), 0x01000193) >>> 0;
    }
    vector[hash % EMBEDDING_DIMENSIONS] += 1;
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
};

/** The embedding model for a local Worker without credentials. */
export const getMockEmbeddingModel = (): EmbeddingModelV4 => ({
  specificationVersion: "v4",
  provider: "mock",
  modelId: `mock:${EMBEDDING_MODEL_ID}`,
  maxEmbeddingsPerCall: 100,
  supportsParallelCalls: true,
  async doEmbed({ values }) {
    return {
      embeddings: values.map(mockVector),
      // About four characters to a token, which is close enough for the mock's usage record.
      usage: { tokens: values.reduce((sum, text) => sum + Math.ceil(text.length / 4), 0) },
      warnings: [],
    };
  },
});

/** What a model call goes through. connection.ts decides which one. */
export type ModelConnection =
  | { kind: "mock" }
  | { kind: "binding"; binding: Ai; gatewayId: string }
  | { kind: "token"; accountId: string; gatewayId: string; apiToken: string };

/** The gateway connection as createAI takes it. Only getModel and getEmbeddingModel call it. */
const providerOf = (connection: Exclude<ModelConnection, { kind: "mock" }>) =>
  createAI(
    connection.kind === "binding"
      ? { binding: connection.binding, id: connection.gatewayId, ...PRIVATE_CALL }
      : {
          accountId: connection.accountId,
          apiToken: connection.apiToken,
          id: connection.gatewayId,
          ...PRIVATE_CALL,
        },
  );

/** The fallbacks are tried in order, only while there is no output yet. */
export function getModel(
  connection: ModelConnection,
  model: ModelChoice,
  fallbacks: ModelChoice[] = [],
): LanguageModelV4 {
  if (connection.kind === "mock") return getMockModel(model.providerModelId);
  const ai = providerOf(connection);

  // The IDs come from the models table, so the compiler cannot know them.
  const create = ({ providerModelId, reasoningEffort }: ModelChoice, legs?: LanguageModelV4[]) =>
    ai(providerModelId as "@cf/openai/gpt-oss-120b", {
      ...(reasoningEffort && {
        reasoningEffort: reasoningEffort === "none" ? null : reasoningEffort,
      }),
      ...(legs?.length && { fallback: legs }),
    });
  // A model object, unlike an ID, keeps its own reasoning effort as a fallback.
  return create(
    model,
    fallbacks.map((fallback) => create(fallback)),
  );
}

/** The model that embeds passages and questions. It goes through the same gateway. */
export function getEmbeddingModel(connection: ModelConnection): EmbeddingModelV4 {
  if (connection.kind === "mock") return getMockEmbeddingModel();
  return providerOf(connection).embedding(EMBEDDING_MODEL_ID);
}

/** The connection of the deployment. Only a local Worker without credentials gets the mock. */
export function environmentConnection(env: ModelEnv): ModelConnection {
  const { AI, AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID } = env;

  if (env.ENVIRONMENT !== "local") {
    if (!AI) throw new ModelSetupError("The AI binding is missing");
    if (!AI_GATEWAY_ID) throw new ModelSetupError("AI_GATEWAY_ID is missing");
    return { kind: "binding", binding: AI, gatewayId: AI_GATEWAY_ID };
  }

  const credentials = { AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID };
  const missing = Object.entries(credentials)
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length === 3) return { kind: "mock" };
  if (!AI_ACCOUNT_ID || !AI_API_TOKEN || !AI_GATEWAY_ID) {
    throw new ModelSetupError(`AI Gateway credentials incomplete. Missing: ${missing.join(", ")}`);
  }
  return {
    kind: "token",
    accountId: AI_ACCOUNT_ID,
    apiToken: AI_API_TOKEN,
    gatewayId: AI_GATEWAY_ID,
  };
}
