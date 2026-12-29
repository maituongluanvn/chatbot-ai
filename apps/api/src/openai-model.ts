import { createOpenAI, type OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import type {
  LanguageModelV4,
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
  SharedV4ProviderMetadata,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";
import type { ModelChoice, ModelConnection } from "./models";

const AUTHOR = "openai/";

export const isOpenAi = (providerModelId: string) => providerModelId.startsWith(AUTHOR);

/** createAI names the model that answered in this place, and the chat reads it from there. */
const nameModel = (metadata: SharedV4ProviderMetadata | undefined, model: string) => ({
  ...metadata,
  cloudflare: { model },
});

/**
 * A model of OpenAI at Cloudflare's address for the Responses API, with the Cloudflare token.
 * createAI can only send these models to the address for chat completions.
 */
export function createOpenAiModel(
  { accountId, gatewayId, apiToken }: Extract<ModelConnection, { kind: "token" }>,
  { providerModelId, reasoningEffort }: ModelChoice,
): LanguageModelV4 {
  const openai = createOpenAI({
    baseURL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
    apiKey: apiToken,
    headers: {
      "cf-aig-gateway-id": gatewayId,
      // The same as PRIVATE_CALL.
      "cf-aig-collect-log": "false",
      "cf-aig-skip-cache": "true",
    },
    // The package knows what a model can do by OpenAI's name. Cloudflare wants its own name.
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        body: JSON.stringify({ ...JSON.parse(String(init?.body)), model: providerModelId }),
      }),
  });
  const options = {
    // Otherwise OpenAI keeps the answer.
    store: false,
    // A summary of the reasoning is refused for some accounts.
    reasoningSummary: null,
    ...(reasoningEffort && { reasoningEffort }),
  } satisfies OpenAILanguageModelResponsesOptions;

  const middleware: LanguageModelV4Middleware = {
    specificationVersion: "v4",
    transformParams: async ({ params }) => ({
      ...params,
      providerOptions: {
        ...params.providerOptions,
        openai: { ...params.providerOptions?.openai, ...options },
      },
    }),
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate();
      return { ...result, providerMetadata: nameModel(result.providerMetadata, providerModelId) };
    },
    wrapStream: async ({ doStream }) => {
      const { stream, ...rest } = await doStream();
      const named = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
        transform(part, controller) {
          controller.enqueue(
            part.type === "finish"
              ? { ...part, providerMetadata: nameModel(part.providerMetadata, providerModelId) }
              : part,
          );
        },
      });
      return { ...rest, stream: stream.pipeThrough(named) };
    },
  };
  return wrapLanguageModel({
    model: openai.responses(providerModelId.slice(AUTHOR.length)),
    middleware,
    modelId: providerModelId,
  });
}

/** What a stream sends before its first output. Every model would repeat it. */
const PREAMBLE = new Set<LanguageModelV4StreamPart["type"]>([
  "stream-start",
  "response-metadata",
  "text-start",
  "reasoning-start",
  // OpenAI sends its reasoning encrypted, so nothing of it was seen.
  "reasoning-end",
  "raw",
]);

/** Reads up to the first output. Throws when the model fails before it. */
async function begin(stream: ReadableStream<LanguageModelV4StreamPart>) {
  const reader = stream.getReader();
  const head: LanguageModelV4StreamPart[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === "error") throw value.error;
      if (value.type === "finish" && value.finishReason.unified === "error") {
        throw new Error("The stream ended in an error before any output");
      }
      head.push(value);
      if (!PREAMBLE.has(value.type)) break;
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return new ReadableStream<LanguageModelV4StreamPart>({
    start(controller) {
      for (const part of head) controller.enqueue(part);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/**
 * Tries each model in order, only while there is no output yet. createAI does this for its own
 * models, but would send a model of OpenAI to another address.
 */
export function chainModels(models: [LanguageModelV4, ...LanguageModelV4[]]): LanguageModelV4 {
  const [first] = models;
  if (models.length === 1) return first;

  async function tryEach<Result>(
    signal: AbortSignal | undefined,
    run: (model: LanguageModelV4) => PromiseLike<Result>,
  ): Promise<Result> {
    let lastError: unknown;
    for (const model of models) {
      try {
        return await run(model);
      } catch (error) {
        if (signal?.aborted) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }

  return {
    specificationVersion: "v4",
    provider: first.provider,
    modelId: first.modelId,
    // The models differ, so the AI SDK loads every file itself.
    supportedUrls: {},
    doGenerate: (options) => tryEach(options.abortSignal, (model) => model.doGenerate(options)),
    doStream: (options) =>
      tryEach(options.abortSignal, async (model) => {
        const result = await model.doStream(options);
        return { ...result, stream: await begin(result.stream) };
      }),
  };
}
