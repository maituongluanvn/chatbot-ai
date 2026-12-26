import { streamText } from "ai";
import { getModel } from "./models";
import type { CloudflareEnv } from "./types";

export interface ChatMessage {
  conversationId: string;
  userId: string;
  text: string;
  abortSignal?: AbortSignal;
}

export class ChatAgent {
  private env: { Bindings: CloudflareEnv["Bindings"] };

  constructor(env: { Bindings: CloudflareEnv["Bindings"] }) {
    this.env = env;
  }

  async onChatMessage(message: ChatMessage): Promise<ReadableStream<string>> {
    const { DB } = this.env.Bindings;
    const now = Date.now();

    const conversation = await DB.prepare(
      "SELECT id, model_id FROM conversations WHERE id = ? AND user_id = ?",
    )
      .bind(message.conversationId, message.userId)
      .first<{ id: string; model_id: string }>();

    if (!conversation) {
      throw new Error("CONVERSATION_NOT_FOUND");
    }

    // Save user message to DB
    const userMessageId = crypto.randomUUID();

    await DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, metadata, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(
        userMessageId,
        message.conversationId,
        "user",
        JSON.stringify({ text: message.text }),
        now,
      )
      .run();

    // Get the model
    const model = await getModel(this.env, conversation.model_id);

    // Get conversation history from D1
    let history: Array<{ role: "user" | "assistant"; content: string }> = [];

    try {
      const rows = await DB.prepare(
        `SELECT role, metadata FROM messages 
         WHERE conversation_id = ? 
         ORDER BY created_at ASC`,
      )
        .bind(message.conversationId)
        .all();

      history = (
        rows.results as Array<{
          role: "user" | "assistant";
          metadata: string | null;
        }>
      ).map((row) => ({
        role: row.role as "user" | "assistant",
        content: row.metadata ? JSON.parse(row.metadata).text : "",
      }));
    } catch (error) {
      console.error("Failed to load conversation history:", error);
    }

    // Stream the response and collect full text
    const startedAt = Date.now();
    const { fullStream } = await streamText({
      model,
      messages: history.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      abortSignal: message.abortSignal,
    });

    // Save the assistant message after streaming completes.
    const assistantMessageId = crypto.randomUUID();

    return new ReadableStream({
      async start(controller) {
        let fullText = "";
        let inputTokens: number | null = null;
        let outputTokens: number | null = null;
        let finishReason = "unknown";

        try {
          for await (const event of fullStream) {
            if (event.type === "text-delta") {
              const text = event.text;
              fullText += text;
              controller.enqueue(text);
            } else if (event.type === "finish") {
              finishReason = event.finishReason ?? finishReason;
            }
          }

          // Save the complete assistant message
          if (fullText) {
            try {
              await DB.prepare(
                `INSERT INTO messages (id, conversation_id, role, metadata, created_at)
                 VALUES (?, ?, ?, ?, ?)`,
              )
                .bind(
                  assistantMessageId,
                  message.conversationId,
                  "assistant",
                  JSON.stringify({ text: fullText }),
                  Date.now(),
                )
                .run();
            } catch (error) {
              console.error("Failed to save assistant message:", error);
            }
          }

          console.info("chat.stream.completed", {
            conversationId: message.conversationId,
            userMessageId,
            assistantMessageId,
            modelId: conversation.model_id,
            inputTokens,
            outputTokens,
            latencyMs: Date.now() - startedAt,
            finishReason,
          });

          controller.close();
        } catch (error) {
          console.error("chat.stream.failed", {
            conversationId: message.conversationId,
            userMessageId,
            assistantMessageId,
            modelId: conversation.model_id,
            latencyMs: Date.now() - startedAt,
            error,
          });
          controller.error(error);
        }
      },
    });
  }
}
