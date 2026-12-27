import { schema } from "@chatbot-ai/db/schema";
import type { ChatMessage, MessageMetadata } from "@chatbot-ai/shared/schemas";
import { AIChatAgent, type ChatResponseResult } from "@cloudflare/ai-chat";
import { MessageType, type OutgoingMessage } from "@cloudflare/ai-chat/types";
import type { Connection } from "agents";
import { convertToModelMessages, streamText } from "ai";
import { drizzle } from "drizzle-orm/d1";
import { readClientFrame } from "./client-frames";
import { MAX_CONTEXT_TOKENS, trimContext } from "./context";
import { describeError, getModel } from "./models";
import { resolveModel } from "./resolve-model";
import type { Env } from "./types";

type OnChatMessage = AIChatAgent<Env>["onChatMessage"];

const NOT_ALLOWED = "This conversation is no longer available.";
const ANSWER_FAILED = "The model could not answer. Please try again.";

const hasImage = ({ parts }: Pick<ChatMessage, "parts">): boolean =>
  parts.some((part) => part.type === "file" && part.mediaType.startsWith("image/"));

class TurnRefusedError extends Error {
  override name = "TurnRefusedError";
}

/** One Durable Object per conversation, named by its ID. It alone holds the message text. */
export class ChatAgent extends AIChatAgent<Env> {
  // Tests replace these on the instance: neither module mocks nor console spies work in workerd.
  createModel: typeof getModel = getModel;
  logger: Pick<Console, "info" | "error"> = console;

  private turns = new Map<string, { startedAt: number; error?: string }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    // AIChatAgent installs its protocol handler on the instance, so wrap that one.
    const handleFrame = this.onMessage.bind(this);
    this.onMessage = async (connection, message) => {
      const frame = readClientFrame(message);
      if (frame.kind === "ignored") return;
      if (frame.kind === "rejected") return this.reject(connection, frame.requestId);

      // A known message ID would overwrite that message.
      const { request } = frame;
      if (request && this.messages.some(({ id }) => id === request.messageId)) {
        return this.reject(connection, request.id);
      }

      return handleFrame(connection, frame.text);
    };
  }

  /** Deletes every message. Safe to repeat. The agent stops itself afterwards. */
  async clearStorage(): Promise<void> {
    for (const connection of this.getConnections()) connection.close(1000, "Deleted");
    await this.destroy();
  }

  countMessages(): number {
    return this.messages.length;
  }

  private reject(connection: Connection, requestId: string) {
    const frame: OutgoingMessage = {
      type: MessageType.CF_AGENT_USE_CHAT_RESPONSE,
      id: requestId,
      body: "The message was not accepted.",
      done: true,
      error: true,
    };
    connection.send(JSON.stringify(frame));
  }

  async onChatMessage(
    _onFinish: Parameters<OnChatMessage>[0],
    options?: Parameters<OnChatMessage>[1],
  ): Promise<Response> {
    const turn: { startedAt: number; error?: string } = { startedAt: Date.now() };
    if (options) this.turns.set(options.requestId, turn);

    try {
      // Read on every turn: a socket stays open after its user is banned, after
      // the conversation is deleted and after its model changes.
      const conversation = await this.env.DB.prepare(
        `UPDATE conversations SET updated_at = ?1
         WHERE id = ?2 AND deleted_at IS NULL AND EXISTS (
           SELECT 1 FROM user WHERE user.id = conversations.user_id
             AND (COALESCE(banned, 0) = 0 OR ban_expires <= ?1)
         )
         RETURNING model_id`,
      )
        .bind(turn.startedAt, this.name)
        .first<{ model_id: string | null }>();
      if (!conversation) throw new TurnRefusedError();

      const { model, fallbacks, unavailableModel, systemPrompt } = await resolveModel(
        drizzle(this.env.DB, { schema }),
        conversation.model_id,
        { hasImages: this.messages.some(hasImage) },
      );
      const languageModel = this.createModel(this.env, model, fallbacks);

      // One request serves every model that may answer, so it must fit the smallest.
      const candidates = [model, ...fallbacks];
      const maxOutputTokens = Math.min(...candidates.map((row) => row.maxOutputTokens));
      const contextTokens = Math.min(...candidates.map((row) => row.contextTokens));
      const maxInputTokens = Math.max(1, contextTokens - maxOutputTokens);

      let answeredBy = languageModel.modelId;
      const result = streamText({
        model: languageModel,
        instructions: systemPrompt,
        messages: trimContext(
          await convertToModelMessages(this.messages),
          Math.min(MAX_CONTEXT_TOKENS, maxInputTokens),
        ),
        abortSignal: options?.abortSignal,
        // Without a limit, Workers AI cuts an answer off after 256 tokens, reasoning included.
        maxOutputTokens,
        // The default logs the whole error, prompt included.
        onError: ({ error }) => {
          turn.error = describeError(error);
        },
      });

      return result.toUIMessageStreamResponse<ChatMessage>({
        messageMetadata: ({ part }): MessageMetadata | undefined => {
          if (part.type === "start") return { modelId: answeredBy, unavailableModel };
          if (part.type === "finish-step") {
            const actual = part.providerMetadata?.cloudflare?.model;
            if (typeof actual === "string") answeredBy = actual;
          }
          if (part.type === "finish") {
            const { inputTokens, outputTokens } = part.totalUsage;
            return { modelId: answeredBy, inputTokens, outputTokens };
          }
        },
        onError: () => ANSWER_FAILED,
      });
    } catch (error) {
      // onChatResponse does not run for a turn that fails before it streams.
      if (options) this.turns.delete(options.requestId);
      this.logger.error("chat.turn.failed", {
        conversationId: this.name,
        requestId: options?.requestId ?? null,
        latencyMs: Date.now() - turn.startedAt,
        status: "error",
        error: describeError(error),
      });
      // The framework sends the message of what is thrown here to the browser.
      throw new Error(error instanceof TurnRefusedError ? NOT_ALLOWED : ANSWER_FAILED);
    }
  }

  protected onChatResponse({ message, requestId, status }: ChatResponseResult) {
    const turn = this.turns.get(requestId);
    this.turns.delete(requestId);
    const metadata = message.metadata as MessageMetadata | undefined;

    const log = {
      conversationId: this.name,
      requestId,
      messageId: message.id,
      modelId: metadata?.modelId ?? null,
      inputTokens: metadata?.inputTokens ?? null,
      outputTokens: metadata?.outputTokens ?? null,
      latencyMs: turn ? Date.now() - turn.startedAt : null,
      status,
    };
    if (status === "error") {
      this.logger.error("chat.turn.failed", { ...log, error: turn?.error ?? "unknown" });
    } else {
      this.logger.info("chat.turn.ended", log);
    }
  }
}
