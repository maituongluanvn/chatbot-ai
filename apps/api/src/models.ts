import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";
import { createAI } from "agents/models/ai-sdk";
import type { Env } from "./types";

type ModelEnv = Pick<
  Env,
  "AI" | "AI_ACCOUNT_ID" | "AI_API_TOKEN" | "AI_GATEWAY_ID" | "ENVIRONMENT"
>;

/** Stored for a conversation that has no model of its own. */
export const DEFAULT_MODEL_ID = "default";
// Must be a model that the Workers Free plan includes. Others fail with code 5035.
const DEFAULT_MODEL = "@cf/openai/gpt-oss-120b";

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

/** Repeats the prompt word by word, so a long prompt gives a long, slow answer. */
export const getMockModel = (): LanguageModelV4 => ({
  specificationVersion: "v4",
  provider: "mock",
  modelId: "mock",
  supportedUrls: {},
  async doGenerate(options) {
    return {
      content: [{ type: "text", text: mockRespond(options) }],
      finishReason,
      usage: mockUsage,
      warnings: [],
    };
  },
  async doStream(options) {
    const words = mockRespond(options).match(/\s*\S+\s*$|\s*\S+/g) ?? [];
    const parts: LanguageModelV4StreamPart[] = [
      { type: "stream-start", warnings: [] },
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

export function getModel(env: ModelEnv, modelId: string): LanguageModelV4 {
  const { AI, AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID } = env;
  const model = (modelId === DEFAULT_MODEL_ID ? DEFAULT_MODEL : modelId) as typeof DEFAULT_MODEL;

  // A deployed Worker uses its binding and never the mock.
  if (env.ENVIRONMENT !== "local") {
    if (!AI) throw new ModelSetupError("The AI binding is missing");
    if (!AI_GATEWAY_ID) throw new ModelSetupError("AI_GATEWAY_ID is missing");
    return createAI({ binding: AI, id: AI_GATEWAY_ID })(model);
  }

  const credentials = { AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID };
  const missing = Object.entries(credentials)
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length === 3) return getMockModel();
  if (!AI_ACCOUNT_ID || !AI_API_TOKEN || !AI_GATEWAY_ID) {
    throw new ModelSetupError(`AI Gateway credentials incomplete. Missing: ${missing.join(", ")}`);
  }
  return createAI({ accountId: AI_ACCOUNT_ID, apiToken: AI_API_TOKEN, id: AI_GATEWAY_ID })(model);
}
