import { streamText } from "ai";
import { getModel } from "./models";
import type { CloudflareEnv } from "./types";

export interface ChatMessage {
  conversationId: string;
  modelId?: string;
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
    const userId = "user-1"; // TODO: get from Access JWT

    // Save user message to DB
    const userMessageId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
    const now = Date.now();

    try {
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
    } catch (error) {
      console.error("Failed to save user message:", error);
    }

    // Get the model
    const model = await getModel(this.env, message.modelId || "default");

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

      history = (rows.results as any[]).map((row) => ({
        role: row.role as "user" | "assistant",
        content: row.metadata ? JSON.parse(row.metadata).text : "",
      }));
    } catch (error) {
      console.error("Failed to load conversation history:", error);
    }

    // Stream the response and collect full text
    const { stream, fullStream } = await streamText({
      model,
      messages: history.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      abortSignal: message.abortSignal,
    });

    // Save the assistant message after streaming completes
    // This is handled by wrapping the stream
    const assistantMessageId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;

    return new ReadableStream({
      async start(controller) {
        let fullText = "";

        try {
          for await (const event of fullStream) {
            if (event.type === "text-delta") {
              const text = event.text;
              fullText += text;
              controller.enqueue(text);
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

          controller.close();
        } catch (error) {
          console.error("Stream error:", error);
          controller.error(error);
        }
      },
    });
  }
}
