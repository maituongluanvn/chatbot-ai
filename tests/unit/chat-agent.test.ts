import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatAgent } from "./chat-agent";
import type { CloudflareEnv } from "./types";

// Mock getModel
vi.mock("./models", () => ({
  getModel: vi.fn().mockResolvedValue({
    id: "test-model",
    provider: "mock",
  }),
}));

describe("ChatAgent", () => {
  let chatAgent: ChatAgent;
  let mockEnv: { Bindings: CloudflareEnv["Bindings"] };

  beforeEach(() => {
    mockEnv = {
      Bindings: {
        DB: {
          prepare: vi.fn().mockReturnValue({
            bind: vi.fn().mockReturnValue({
              run: vi.fn().mockResolvedValue({ success: true }),
              all: vi.fn().mockResolvedValue({ results: [] }),
            }),
          }),
        },
      } as any,
    };

    chatAgent = new ChatAgent(mockEnv);
  });

  it("should create a ChatAgent instance", () => {
    expect(chatAgent).toBeDefined();
  });

  it("should return a ReadableStream", async () => {
    const stream = await chatAgent.onChatMessage({
      conversationId: "conv-1",
      text: "Hello",
    });

    expect(stream).toBeInstanceOf(ReadableStream);
  });
});
