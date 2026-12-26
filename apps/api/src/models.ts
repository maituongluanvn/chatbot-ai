import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4FinishReason,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";
import type { CloudflareEnv } from "./types";

type ModelEnv = {
  Bindings: Pick<CloudflareEnv["Bindings"], "AI_ACCOUNT_ID" | "AI_API_TOKEN" | "AI_GATEWAY_ID">;
};

const finishReason: LanguageModelV4FinishReason = { unified: "stop", raw: "stop" };

const usage: LanguageModelV4Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};

const mockRespond = ({ prompt }: LanguageModelV4CallOptions): string => {
  const lastUserMessage = prompt.findLast((message) => message.role === "user");
  const text = lastUserMessage?.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
  return `Mock response to: ${(text ?? "").substring(0, 50)}...`;
};

export const getMockModel = (): LanguageModelV4 => ({
  specificationVersion: "v4",
  provider: "mock",
  modelId: "mock",
  supportedUrls: {},
  async doGenerate(options) {
    return {
      content: [{ type: "text", text: mockRespond(options) }],
      finishReason,
      usage,
      warnings: [],
    };
  },
  async doStream(options) {
    const parts: LanguageModelV4StreamPart[] = [
      { type: "stream-start", warnings: [] },
      { type: "text-start", id: "0" },
      { type: "text-delta", id: "0", delta: mockRespond(options) },
      { type: "text-end", id: "0" },
      { type: "finish", finishReason, usage },
    ];
    return {
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      }),
    };
  },
});

export async function getModel(env: ModelEnv, _modelId: string): Promise<LanguageModelV4> {
  const { AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID } = env.Bindings;

  // All three are set: use AI Gateway REST API
  if (AI_ACCOUNT_ID && AI_API_TOKEN && AI_GATEWAY_ID) {
    // For now, return mock; will implement AI Gateway REST API
    return getMockModel();
  }

  // All three are empty: use mock
  if (!AI_ACCOUNT_ID && !AI_API_TOKEN && !AI_GATEWAY_ID) {
    return getMockModel();
  }

  // Partial set: error
  const missing = [];
  if (!AI_ACCOUNT_ID) missing.push("AI_ACCOUNT_ID");
  if (!AI_API_TOKEN) missing.push("AI_API_TOKEN");
  if (!AI_GATEWAY_ID) missing.push("AI_GATEWAY_ID");
  throw new Error(`AI Gateway credentials incomplete. Missing: ${missing.join(", ")}`);
}
