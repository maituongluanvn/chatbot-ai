import { env as workerEnv } from "cloudflare:workers";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatAgent } from "./chat-agent";
import { getMockModel } from "./models";
import type { CloudflareEnv } from "./types";

const env = workerEnv as unknown as CloudflareEnv["Bindings"];
const userId = "user-1";

const partialAnswer: LanguageModelV4StreamPart[] = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "0" },
  { type: "text-delta", id: "0", delta: "Partial" },
];

const readAll = async (stream: ReadableStream<string>) => {
  let text = "";
  for await (const chunk of stream) text += chunk;
  return text;
};

describe("ChatAgent", () => {
  const createModel = vi.fn();
  const logger = { info: vi.fn(), error: vi.fn() };
  const agent = new ChatAgent({ Bindings: env }, { createModel, logger });
  let conversationId: string;

  const savedMessages = async () => {
    const { results } = await env.DB.prepare(
      "SELECT role, metadata FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid",
    )
      .bind(conversationId)
      .all<{ role: string; metadata: string }>();
    return results.map((row) => [row.role, JSON.parse(row.metadata).text]);
  };

  beforeEach(async () => {
    conversationId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO conversations VALUES (?, ?, 'default', 1, 1)")
      .bind(conversationId, userId)
      .run();
    vi.clearAllMocks();
    createModel.mockResolvedValue(getMockModel());
  });

  it("streams the answer, saves both messages and logs token usage", async () => {
    const answer = await readAll(
      await agent.onChatMessage({ conversationId, userId, text: "Hello" }),
    );

    expect(answer).toBe("Mock response to: Hello...");
    expect(await savedMessages()).toEqual([
      ["user", "Hello"],
      ["assistant", answer],
    ]);
    expect(logger.info).toHaveBeenCalledWith(
      "chat.stream.completed",
      expect.objectContaining({ inputTokens: 10, outputTokens: 20, finishReason: "stop" }),
    );

    const row = await env.DB.prepare("SELECT updated_at FROM conversations WHERE id = ?")
      .bind(conversationId)
      .first<{ updated_at: number }>();
    expect(row?.updated_at).toBeGreaterThan(1);
  });

  it("rejects another user's conversation and saves nothing", async () => {
    await expect(
      agent.onChatMessage({ conversationId, userId: "user-2", text: "Hello" }),
    ).rejects.toThrow("CONVERSATION_NOT_FOUND");
    expect(await savedMessages()).toEqual([]);
  });

  it("fails the stream on a model error, without logging message text", async () => {
    createModel.mockResolvedValue(
      new MockLanguageModelV4({
        doStream: async () => ({
          stream: new ReadableStream<LanguageModelV4StreamPart>({
            start(controller) {
              for (const part of partialAnswer) controller.enqueue(part);
              controller.enqueue({ type: "error", error: new Error("echo: my secret") });
              controller.close();
            },
          }),
        }),
      }),
    );

    const stream = await agent.onChatMessage({ conversationId, userId, text: "my secret" });

    await expect(readAll(stream)).rejects.toThrow("CHAT_STREAM_FAILED");
    expect(await savedMessages()).toEqual([
      ["user", "my secret"],
      ["assistant", "Partial"],
    ]);
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      "chat.stream.failed",
      expect.objectContaining({ conversationId, error: "Error" }),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("my secret");
  });

  it("aborts the model and saves the partial answer when the client disconnects", async () => {
    let modelSignal: AbortSignal | undefined;
    createModel.mockResolvedValue(
      new MockLanguageModelV4({
        doStream: async ({ abortSignal }) => {
          modelSignal = abortSignal;
          return {
            stream: new ReadableStream<LanguageModelV4StreamPart>({
              start(controller) {
                for (const part of partialAnswer) controller.enqueue(part);
                abortSignal?.addEventListener("abort", () => controller.error(abortSignal.reason));
              },
            }),
          };
        },
      }),
    );

    let running: Promise<unknown> | undefined;
    const stream = await agent.onChatMessage({
      conversationId,
      userId,
      text: "Hello",
      waitUntil: (promise) => {
        running = promise;
      },
    });
    const reader = stream.getReader();
    expect((await reader.read()).value).toBe("Partial");
    await reader.cancel();
    await running;

    expect(modelSignal?.aborted).toBe(true);
    expect(await savedMessages()).toEqual([
      ["user", "Hello"],
      ["assistant", "Partial"],
    ]);
  });
});
