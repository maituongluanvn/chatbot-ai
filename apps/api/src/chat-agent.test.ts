import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatAgent } from "./chat-agent";
import type { CloudflareEnv } from "./types";

vi.mock("./models", async () => {
  const { MockLanguageModelV4 } = await import("ai/test");
  return { getModel: vi.fn().mockResolvedValue(new MockLanguageModelV4()) };
});

describe("ChatAgent", () => {
  let chatAgent: ChatAgent;
  let mockEnv: { Bindings: CloudflareEnv["Bindings"] };

  beforeEach(() => {
    mockEnv = {
      Bindings: {
        DB: {
          prepare: vi
            .fn()
            .mockReturnValueOnce({
              bind: vi.fn().mockReturnValue({
                first: vi.fn().mockResolvedValue({ id: "conv-1", model_id: "default" }),
              }),
            })
            .mockReturnValue({
              bind: vi.fn().mockReturnValue({
                run: vi.fn().mockResolvedValue({ success: true }),
                all: vi.fn().mockResolvedValue({ results: [] }),
              }),
            }),
        } as unknown as D1Database,
      },
    } as { Bindings: CloudflareEnv["Bindings"] };

    chatAgent = new ChatAgent(mockEnv);
  });

  it("creates a ChatAgent instance", () => {
    expect(chatAgent).toBeDefined();
  });

  it("returns a ReadableStream for valid owned conversation", async () => {
    const stream = await chatAgent.onChatMessage({
      conversationId: "conv-1",
      userId: "user-1",
      text: "Hello",
    });

    expect(stream).toBeInstanceOf(ReadableStream);
  });
});
