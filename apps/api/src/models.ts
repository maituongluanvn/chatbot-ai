import { LanguageModelV1 } from "ai";

const mockRespond = async (prompt: string): Promise<string> => {
  // Simulate a streamed response
  return `Mock response to: ${prompt.substring(0, 50)}...`;
};

export const getMockModel = (): LanguageModelV1 => {
  return {
    specificationVersion: "v1",
    modelId: "mock",
    defaultObjectGenerationMode: "tool",
    async doGenerate(options) {
      const response = await mockRespond(options.prompt[0].content || "");
      return {
        rawCall: { rawPrompt: "", rawSettings: {} },
        finishReason: "stop",
        usage: {
          promptTokens: 10,
          completionTokens: 20,
        },
        text: response,
      };
    },
    async doStream(options) {
      const response = await mockRespond(options.prompt[0].content || "");
      return {
        stream: {
          async *[Symbol.asyncIterator]() {
            yield { type: "text-delta", textDelta: response } as const;
          },
        },
        rawCall: { rawPrompt: "", rawSettings: {} },
        rawCallPrompt: "",
      };
    },
  };
};

export async function getModel(
  env: Env,
  modelId: string
): Promise<LanguageModelV1> {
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
  throw new Error(
    `AI Gateway credentials incomplete. Missing: ${missing.join(", ")}`
  );
}
