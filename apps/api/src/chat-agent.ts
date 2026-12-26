import { streamText } from "ai";
import { getModel } from "./models";
import type { CloudflareEnv } from "./types";

export interface ChatMessage {
  conversationId: string;
  userId: string;
  text: string;
  abortSignal?: AbortSignal;
  /** Keeps the Worker alive to save a partial answer after the client disconnects. */
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface MessageRow {
  role: "user" | "assistant";
  metadata: string | null;
}

// AI SDK errors carry the full prompt, so only the name is safe to log.
const errorName = (error: unknown): string => (error instanceof Error ? error.name : typeof error);

export class ChatAgent {
  private env: { Bindings: CloudflareEnv["Bindings"] };
  private createModel: typeof getModel;
  private logger: Pick<Console, "info" | "error">;

  // Tests pass their own model and logger: console cannot be spied on in workerd.
  constructor(
    env: { Bindings: CloudflareEnv["Bindings"] },
    { createModel = getModel, logger = console as Pick<Console, "info" | "error"> } = {},
  ) {
    this.env = env;
    this.createModel = createModel;
    this.logger = logger;
  }

  async onChatMessage(message: ChatMessage): Promise<ReadableStream<string>> {
    const { DB } = this.env.Bindings;
    const { logger } = this;
    const { conversationId } = message;

    const conversation = await DB.prepare(
      "SELECT id, model_id FROM conversations WHERE id = ? AND user_id = ?",
    )
      .bind(conversationId, message.userId)
      .first<{ id: string; model_id: string }>();

    if (!conversation) {
      throw new Error("CONVERSATION_NOT_FOUND");
    }

    // Before saving anything, so a configuration error does not leave an unanswered message.
    const model = await this.createModel(this.env, conversation.model_id);

    const saveMessage = async (id: string, role: MessageRow["role"], text: string) => {
      const now = Date.now();
      await DB.batch([
        DB.prepare(
          `INSERT INTO messages (id, conversation_id, role, metadata, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).bind(id, conversationId, role, JSON.stringify({ text }), now),
        DB.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").bind(
          now,
          conversationId,
        ),
      ]);
    };

    const userMessageId = crypto.randomUUID();
    await saveMessage(userMessageId, "user", message.text);

    // rowid breaks ties between messages saved in the same millisecond.
    const history = await DB.prepare(
      `SELECT role, metadata FROM messages
       WHERE conversation_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
      .bind(conversationId)
      .all<MessageRow>();

    const startedAt = Date.now();
    const assistantMessageId = crypto.randomUUID();
    const disconnect = new AbortController();
    const { fullStream } = streamText({
      model,
      messages: history.results.map((row) => ({
        role: row.role,
        content: row.metadata ? (JSON.parse(row.metadata).text ?? "") : "",
      })),
      abortSignal: message.abortSignal
        ? AbortSignal.any([message.abortSignal, disconnect.signal])
        : disconnect.signal,
      // The default logs the whole error, prompt included. Failures are logged below.
      onError: () => {},
    });

    const run = async (controller: ReadableStreamDefaultController<string>) => {
      let fullText = "";
      let inputTokens: number | null = null;
      let outputTokens: number | null = null;
      let finishReason = "unknown";
      let failure: { error: unknown } | null = null;

      try {
        for await (const event of fullStream) {
          if (event.type === "text-delta") {
            fullText += event.text;
            if (!disconnect.signal.aborted) controller.enqueue(event.text);
          } else if (event.type === "finish") {
            finishReason = event.finishReason;
            inputTokens = event.totalUsage.inputTokens ?? null;
            outputTokens = event.totalUsage.outputTokens ?? null;
          } else if (event.type === "abort") {
            finishReason = "abort";
          } else if (event.type === "error") {
            // The SDK reports model errors as events; it does not throw them.
            failure = { error: event.error };
          }
        }
      } catch (error) {
        failure = { error };
      }

      // Also after Stop or a failure: keep the part of the answer the user saw.
      if (fullText) {
        try {
          await saveMessage(assistantMessageId, "assistant", fullText);
        } catch (error) {
          failure ??= { error };
        }
      }

      const log = {
        conversationId,
        userMessageId,
        assistantMessageId,
        modelId: conversation.model_id,
        inputTokens,
        outputTokens,
        latencyMs: Date.now() - startedAt,
        finishReason,
      };

      if (failure) {
        logger.error("chat.stream.failed", { ...log, error: errorName(failure.error) });
        if (!disconnect.signal.aborted) controller.error(new Error("CHAT_STREAM_FAILED"));
        return;
      }

      logger.info("chat.stream.completed", log);
      if (!disconnect.signal.aborted) controller.close();
    };

    return new ReadableStream<string>({
      start(controller) {
        // Not awaited: cancel() is only called once start() has returned.
        const running = run(controller);
        message.waitUntil?.(running);
      },
      cancel() {
        disconnect.abort();
      },
    });
  }
}
