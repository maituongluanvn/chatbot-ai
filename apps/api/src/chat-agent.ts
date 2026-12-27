import { schema } from "@chatbot-ai/db/schema";
import {
  type ChatMessage,
  type ChatRequestBody,
  type MessageMetadata,
  TITLE_FRAME,
} from "@chatbot-ai/shared/schemas";
import { AIChatAgent, type ChatResponseResult } from "@cloudflare/ai-chat";
import { MessageType, type OutgoingMessage } from "@cloudflare/ai-chat/types";
import type { Connection } from "agents";
import { convertToModelMessages, streamText } from "ai";
import { drizzle } from "drizzle-orm/d1";
import { readClientFrame, toRequestFrame } from "./client-frames";
import { MAX_CONTEXT_TOKENS, trimContext } from "./context";
import { describeError, getModel } from "./models";
import { resolveModel, resolveTitleModel } from "./resolve-model";
import { writeTitle } from "./title";
import type { Env } from "./types";

type OnChatMessage = AIChatAgent<Env>["onChatMessage"];

const NOT_ALLOWED = "This conversation is no longer available.";
const ANSWER_FAILED = "The model could not answer. Please try again.";

const hasImage = ({ parts }: Pick<ChatMessage, "parts">): boolean =>
  parts.some((part) => part.type === "file" && part.mediaType.startsWith("image/"));

class TurnRefusedError extends Error {
  override name = "TurnRefusedError";
}

// ?1 is the time and ?2 the conversation.
const MAY_ANSWER = `id = ?2 AND deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM user WHERE user.id = conversations.user_id
    AND (COALESCE(banned, 0) = 0 OR ban_expires <= ?1)
)`;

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
      if (frame.kind === "accepted") return handleFrame(connection, frame.text);

      const text = await this.acceptRequest(connection, frame.body, frame.id);
      return text ? handleFrame(connection, text) : this.reject(connection, frame.id);
    };
  }

  /** Returns the frame to handle, or null when the request does not fit the transcript. */
  private async acceptRequest(
    connection: Connection,
    body: ChatRequestBody,
    requestId: string,
  ): Promise<string | null> {
    const known = (id: string) => this.messages.findIndex((message) => message.id === id);

    if (body.trigger === "submit-message") {
      // A known message ID would overwrite that message.
      if (known(body.messages[0].id) !== -1) return null;
      if (body.replaces) {
        const index = known(body.replaces);
        if (this.messages[index]?.role !== "user") return null;
        if (!(await this.keepOnly(index, connection))) return null;
      }
      return toRequestFrame(requestId, body.trigger, body.messages);
    }

    const index = known(body.messageId);
    if (index === -1) return null;
    const end = this.messages[index].role === "user" ? index + 1 : index;
    if (this.messages[end - 1]?.role !== "user") return null;
    if (!(await this.keepOnly(end, connection))) return null;
    return toRequestFrame(requestId, body.trigger, this.messages as ChatMessage[]);
  }

  /** Removes every message from an index on. Refused while an answer is being written. */
  private async keepOnly(count: number, sender: Connection): Promise<boolean> {
    if (this.isCutting) return false;
    this.isCutting = true;
    try {
      const last = this.messages.at(-1)?.id;
      if (!(await this.waitUntilStable({ timeout: 50 }))) return false;
      // Another tab may have asked something while this waited. A refused turn must cut nothing.
      if (this.messages.at(-1)?.id !== last || !(await this.isOpen())) return false;
      if (count < this.messages.length) {
        const kept = this.messages.slice(0, count);
        await this.persistMessages(kept, [sender.id], { _deleteStaleRows: true });
      }
      return true;
    } finally {
      this.isCutting = false;
    }
  }

  private isCutting = false;

  /** Whether the conversation still exists and its user may use it. */
  private async isOpen(): Promise<boolean> {
    const row = await this.env.DB.prepare(`SELECT 1 FROM conversations WHERE ${MAY_ANSWER}`)
      .bind(Date.now(), this.name)
      .first();
    return row !== null;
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
        `UPDATE conversations SET updated_at = ?1 WHERE ${MAY_ANSWER} RETURNING model_id`,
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
      // Not awaited: the answer is finished, whatever becomes of the title.
      if (status === "completed") this.ctx.waitUntil(this.nameConversation());
    }
  }

  /** Gives an untitled conversation a title. A failure is only logged. */
  private async nameConversation(): Promise<void> {
    const startedAt = Date.now();
    const log = { conversationId: this.name };
    try {
      const row = await this.env.DB.prepare(
        "SELECT 1 FROM conversations WHERE id = ? AND title IS NULL AND deleted_at IS NULL",
      )
        .bind(this.name)
        .first();
      if (!row) return;

      const model = await resolveTitleModel(drizzle(this.env.DB, { schema }));
      const title = await writeTitle(
        this.createModel(this.env, model),
        this.messages as ChatMessage[],
      );
      if (!title) throw new Error("Empty title");
      // The user may have named it in the meantime.
      const saved = await this.env.DB.prepare(
        "UPDATE conversations SET title = ? WHERE id = ? AND title IS NULL RETURNING id",
      )
        .bind(title, this.name)
        .first();
      if (saved) this.broadcast(JSON.stringify({ type: TITLE_FRAME, title }));
      this.logger.info("chat.title.ended", {
        ...log,
        modelId: model.providerModelId,
        latencyMs: Date.now() - startedAt,
      });
    } catch (error) {
      this.logger.error("chat.title.failed", { ...log, error: describeError(error) });
    }
  }
}
