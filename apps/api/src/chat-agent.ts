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
import { streamText } from "ai";
import { drizzle } from "drizzle-orm/d1";
import { readClientFrame, toRequestFrame } from "./client-frames";
import { MAX_CONTEXT_TOKENS, trimContext } from "./context";
import {
  FILE_INSTRUCTIONS,
  filesOf,
  hasImage,
  imageBytes,
  MAX_IMAGE_BYTES,
  toModelMessages,
} from "./file-context";
import { findFiles, markFiles, toFileInfo } from "./files";
import { describeError, getModel } from "./models";
import { fileLimits, loadModels, resolveModel, resolveTitleModel } from "./resolve-model";
import { writeTitle } from "./title";
import type { Env } from "./types";

type OnChatMessage = AIChatAgent<Env>["onChatMessage"];

const NOT_ALLOWED = "This conversation is no longer available.";
const ANSWER_FAILED = "The model could not answer. Please try again.";

const FILE_GONE = "A file is no longer there. Attach it again.";
const NOT_ACCEPTED = "The message was not accepted.";

/** The message is for the user. */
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
      if (frame.kind === "rejected") {
        return this.reject(connection, frame.requestId, NOT_ACCEPTED);
      }
      if (frame.kind === "accepted") return handleFrame(connection, frame.text);

      let text: string;
      try {
        text = await this.acceptRequest(connection, frame.body, frame.id);
      } catch (error) {
        const isRefusal = error instanceof TurnRefusedError;
        if (!isRefusal) {
          this.logger.error("chat.request.failed", {
            conversationId: this.name,
            requestId: frame.id,
            error: describeError(error),
          });
        }
        return this.reject(connection, frame.id, isRefusal ? error.message : ANSWER_FAILED);
      }
      return handleFrame(connection, text);
    };
  }

  /** Returns the frame to handle. Throws when the request does not fit the transcript. */
  private async acceptRequest(
    connection: Connection,
    body: ChatRequestBody,
    requestId: string,
  ): Promise<string> {
    const messages = this.messages as ChatMessage[];
    const known = (id: string) => messages.findIndex((message) => message.id === id);

    if (body.trigger === "regenerate-message") {
      const index = known(body.messageId);
      const end = messages[index]?.role === "user" ? index + 1 : index;
      if (messages[end - 1]?.role !== "user") throw new TurnRefusedError(NOT_ACCEPTED);
      await this.checkImages(messages.slice(0, end));
      await this.keepOnly(end, connection);
      return toRequestFrame(requestId, body.trigger, this.messages as ChatMessage[]);
    }

    // A known message ID would overwrite that message.
    const [sent] = body.messages;
    const index = body.replaces === undefined ? messages.length : known(body.replaces);
    if (known(sent.id) !== -1 || (body.replaces && messages[index]?.role !== "user")) {
      throw new TurnRefusedError(NOT_ACCEPTED);
    }

    const message = { ...sent, parts: await this.lookUpFiles(sent.parts) };
    const fileIds = filesOf([message]).map(({ id }) => id);
    await this.checkImages([...messages.slice(0, index), message]);
    try {
      const count = await markFiles(this.db, this.name, fileIds, "sent");
      if (count !== fileIds.length) throw new TurnRefusedError(FILE_GONE);
      if (body.replaces) await this.keepOnly(index, connection, fileIds);
    } catch (error) {
      await this.releaseFiles(fileIds);
      throw error;
    }
    return toRequestFrame(requestId, body.trigger, [message]);
  }

  /** Files are named by their ID. Everything else about them comes from the database. */
  private async lookUpFiles(
    parts: Extract<ChatRequestBody, { trigger: "submit-message" }>["messages"][0]["parts"],
  ): Promise<ChatMessage["parts"]> {
    const ids = parts.flatMap((part) => (part.type === "data-file" ? [part.data.id] : []));
    if (ids.length === 0) return parts.filter((part) => part.type === "text");

    const { maxFilesPerMessage } = fileLimits((await loadModels(this.db)).settings);
    if (ids.length > maxFilesPerMessage) {
      throw new TurnRefusedError(`A message can have ${maxFilesPerMessage} files at most.`);
    }
    if (new Set(ids).size !== ids.length) throw new TurnRefusedError(NOT_ACCEPTED);
    const rows = await findFiles(this.db, this.name, ids);
    if (rows.length !== ids.length) throw new TurnRefusedError(FILE_GONE);
    if (imageBytes(rows) > MAX_IMAGE_BYTES) {
      throw new TurnRefusedError(
        `The images of a message can have ${MAX_IMAGE_BYTES / 1024 / 1024} MB together at most.`,
      );
    }
    return [
      ...rows.map((row) => ({ type: "data-file", data: toFileInfo(row) }) as const),
      ...parts.filter((part) => part.type === "text"),
    ];
  }

  /** Checked before anything is saved or removed, so a refused message changes nothing. */
  private async checkImages(messages: ChatMessage[]): Promise<void> {
    if (!hasImage(messages)) return;
    const row = await this.env.DB.prepare("SELECT model_id FROM conversations WHERE id = ?")
      .bind(this.name)
      .first<{ model_id: string | null }>();
    const { imageProblem } = await resolveModel(this.db, row?.model_id ?? null, {
      hasImages: true,
    });
    if (imageProblem) throw new TurnRefusedError(imageProblem);
  }

  /** Files that no message uses any more. The daily job removes them. */
  private async releaseFiles(ids: string[]): Promise<void> {
    const used = new Set(filesOf(this.messages as ChatMessage[]).map(({ id }) => id));
    const unused = ids.filter((id) => !used.has(id));
    await markFiles(this.db, this.name, unused, "ready");
  }

  /** Removes every message from an index on. Refused while an answer is being written. */
  private async keepOnly(count: number, sender: Connection, keptFiles: string[] = []) {
    if (this.isCutting) throw new TurnRefusedError(NOT_ACCEPTED);
    this.isCutting = true;
    try {
      const last = this.messages.at(-1)?.id;
      const isStable = await this.waitUntilStable({ timeout: 50 });
      // Another tab may have asked something while this waited. A refused turn must cut nothing.
      if (!isStable || this.messages.at(-1)?.id !== last || !(await this.isOpen())) {
        throw new TurnRefusedError(NOT_ACCEPTED);
      }
      if (count < this.messages.length) {
        const removed = filesOf(this.messages.slice(count) as ChatMessage[]);
        const kept = this.messages.slice(0, count);
        await this.persistMessages(kept, [sender.id], { _deleteStaleRows: true });
        await this.releaseFiles(
          removed.map(({ id }) => id).filter((id) => !keptFiles.includes(id)),
        );
      }
    } finally {
      this.isCutting = false;
    }
  }

  private get db() {
    return drizzle(this.env.DB, { schema });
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

  private reject(connection: Connection, requestId: string, reason: string) {
    const frame: OutgoingMessage = {
      type: MessageType.CF_AGENT_USE_CHAT_RESPONSE,
      id: requestId,
      body: reason,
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
      const { db } = this;
      // Read on every turn: a socket stays open after its user is banned, after
      // the conversation is deleted and after its model changes.
      const conversation = await this.env.DB.prepare(
        `UPDATE conversations SET updated_at = ?1 WHERE ${MAY_ANSWER} RETURNING model_id`,
      )
        .bind(turn.startedAt, this.name)
        .first<{ model_id: string | null }>();
      if (!conversation) throw new TurnRefusedError(NOT_ALLOWED);

      const { model, fallbacks, unavailableModel, systemPrompt, imageProblem } = await resolveModel(
        db,
        conversation.model_id,
        { hasImages: hasImage(this.messages as ChatMessage[]) },
      );
      if (imageProblem) throw new TurnRefusedError(imageProblem);
      const languageModel = this.createModel(this.env, model, fallbacks);

      // One request serves every model that may answer, so it must fit the smallest.
      const candidates = [model, ...fallbacks];
      const maxOutputTokens = Math.min(...candidates.map((row) => row.maxOutputTokens));
      const contextTokens = Math.min(...candidates.map((row) => row.contextTokens));
      const inputTokens = Math.max(1, contextTokens - maxOutputTokens);
      const maxInputTokens = Math.min(MAX_CONTEXT_TOKENS, inputTokens);
      const input = await toModelMessages(
        db,
        this.env.BUCKET,
        this.name,
        this.messages as ChatMessage[],
        // The other half is for the conversation itself.
        Math.floor(maxInputTokens / 2),
      );
      const cutFiles = input.cutFiles.length > 0 ? input.cutFiles : undefined;

      let answeredBy = languageModel.modelId;
      const result = streamText({
        model: languageModel,
        instructions:
          [systemPrompt, input.hasDocuments && FILE_INSTRUCTIONS].filter(Boolean).join("\n\n") ||
          undefined,
        messages: trimContext(input.messages, maxInputTokens),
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
          if (part.type === "start") {
            return { modelId: answeredBy, unavailableModel, cutFiles };
          }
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
      throw new Error(error instanceof TurnRefusedError ? error.message : ANSWER_FAILED);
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

      const model = await resolveTitleModel(this.db);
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
