import { schema } from "@chatbot-ai/db/schema";
import {
  type ChatMessage,
  type ChatRequestBody,
  GUEST_LIMIT,
  isImage,
  type MessageMetadata,
  USER_LIMIT,
} from "@chatbot-ai/shared/schemas";
import { AIChatAgent, type ChatResponseResult } from "@cloudflare/ai-chat";
import { MessageType, type OutgoingMessage } from "@cloudflare/ai-chat/types";
import type { Connection } from "agents";
import { streamText } from "ai";
import { drizzle } from "drizzle-orm/d1";
import { sendAlert } from "./alerts";
import { readClientFrame, toRequestFrame } from "./client-frames";
import { loadConnection } from "./connection";
import {
  BYTES_PER_TOKEN,
  byteLength,
  IMAGE_TOKENS,
  MAX_CONTEXT_TOKENS,
  tokensOf,
  trimContext,
} from "./context";
import {
  FILE_INSTRUCTIONS,
  filesOf,
  hasImage,
  imageBytes,
  MAX_IMAGE_BYTES,
  toModelMessages,
} from "./file-context";
import { findFiles, markFiles, toFileInfo } from "./files";
import { log, logTo } from "./log";
import { MEMORY_BUDGET, memoryInstructions } from "./memory";
import { describeError, explainFailure, getModel } from "./models";
import { nameConversation, type PostTurn, saveMemories } from "./post-turn";
import { storeOf } from "./projects";
import { isWithinRate, maySend } from "./rate-limit";
import {
  fileLimits,
  loadModels,
  type ModelRow,
  type ResolvedModel,
  resolveModel,
} from "./resolve-model";
import { DAY_MS } from "./time";
import type { Env } from "./types";
import {
  costOf,
  dayOf,
  type Outcome,
  releaseUsage,
  reserveUsage,
  settleUsage,
  type Tokens,
  usageLimits,
} from "./usage";
import {
  canSearch,
  reservedForSearches,
  searchesFor,
  searchFee,
  webSearch,
  withoutSearches,
} from "./web-search";

type OnChatMessage = AIChatAgent<Env>["onChatMessage"];

const NOT_ALLOWED = "This conversation is no longer available.";
const ANSWER_FAILED = "The model could not answer. Please try again.";

const BUSY = "Wait until the current answer is finished.";
const TOO_FAST = "You are sending messages too fast. Wait a minute and try again.";
const SITE_LIMIT = "This site has reached its limit for today. Please try again tomorrow.";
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
) AND EXISTS (
  SELECT 1 FROM session WHERE session.user_id = conversations.user_id AND expires_at > ?1
)`;

/** What a conversation's project and agent add to a turn. */
interface Setup {
  /** The conversation's own model, else its agent's. Null follows the default. */
  modelId: string | null;
  /** The project's, then its saved facts, then the agent's. After the admin's prompt. */
  instructions?: string;
}

/** The chat's own model wins over its agent's. A deleted project or agent adds nothing. */
async function setupOf(env: Env, conversationId: string, modelId: string | null): Promise<Setup> {
  const links = await env.DB.prepare(
    `SELECT agents.instructions AS agentInstructions, agents.model_id AS agentModelId,
       projects.id AS projectId, projects.uses_memory AS usesMemory
     FROM conversations
     LEFT JOIN agents ON agents.id = conversations.agent_id
       AND agents.user_id = conversations.user_id
     LEFT JOIN projects ON projects.id = conversations.project_id
       AND projects.user_id = conversations.user_id AND projects.deleted_at IS NULL
     WHERE conversations.id = ?`,
  )
    .bind(conversationId)
    .first<{
      agentInstructions: string | null;
      agentModelId: string | null;
      projectId: string | null;
      usesMemory: number | null;
    }>();
  // Its own store holds the text. D1 only says which project it is.
  const store = links?.projectId ? storeOf(env, links.projectId) : null;
  const project = store ? await store.getInstructions() : "";
  // Newest first, within a fixed budget, so that a long project cannot crowd out the chat.
  const facts = store && links?.usesMemory ? await store.memoriesForPrompt(MEMORY_BUDGET) : [];
  const memories = facts.length > 0 ? memoryInstructions(facts) : "";
  return {
    modelId: modelId ?? links?.agentModelId ?? null,
    instructions:
      [project, memories, links?.agentInstructions].filter(Boolean).join("\n\n") || undefined,
  };
}

/** One answer, from the moment its message is accepted. */
interface Turn {
  startedAt: number;
  /** What the model may use at most. */
  reserved: Tokens;
  /** The model that was chosen first, and those that may answer in its place. */
  models: ModelRow[];
  /** The Worker's ID of the request that opened the socket. */
  connectionRequestId?: string;
  error?: string;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const bytesOf = (value: unknown) => byteLength(JSON.stringify(value));

/** The most tokens that one turn may use. One request must fit every model that may answer. */
function budgetOf({ model, fallbacks }: ResolvedModel) {
  const candidates = [model, ...fallbacks];
  const output = Math.min(...candidates.map((row) => row.maxOutputTokens));
  const context = Math.min(...candidates.map((row) => row.contextTokens));
  const input = Math.min(MAX_CONTEXT_TOKENS, Math.max(1, context - output));
  // The other half is for the conversation itself.
  return { candidates, input, output, documents: Math.floor(input / 2) };
}

function estimate(messages: ChatMessage[], resolved: ResolvedModel, setup: Setup): Tokens {
  const budget = budgetOf(resolved);
  const files = filesOf(messages);
  const images = files.filter(({ mime }) => isImage(mime)).length;
  const input =
    Math.ceil(bytesOf([resolved.systemPrompt, setup.instructions, messages]) / BYTES_PER_TOKEN) +
    images * IMAGE_TOKENS +
    (files.length > images ? budget.documents : 0);
  return { input: Math.min(budget.input, input), output: budget.output };
}

/** One Durable Object per conversation, named by its ID. It alone holds the message text. */
export class ChatAgent extends AIChatAgent<Env> {
  // Tests replace these on the instance: neither module mocks nor console spies work in workerd.
  createModel: typeof getModel = getModel;
  logger: Pick<typeof log, "info" | "error"> = log;

  private turns = new Map<string, Turn>();
  private isAccepting = false;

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

      // Two tabs can send at the same time. One conversation writes one answer at a time.
      if (this.isAccepting) return this.reject(connection, frame.id, BUSY);
      this.isAccepting = true;
      try {
        const text = await this.acceptRequest(connection, frame.body, frame.id);
        await handleFrame(connection, text);
      } catch (error) {
        const isRefusal = error instanceof TurnRefusedError;
        if (!isRefusal) {
          await logTo(
            this.env,
            "error",
            "chat.request.failed",
            {
              conversationId: this.name,
              requestId: frame.id,
              error: describeError(error),
            },
            this.logger,
          );
        }
        this.reject(connection, frame.id, isRefusal ? error.message : ANSWER_FAILED);
      } finally {
        this.isAccepting = false;
      }
    };

    const handleConnect = this.onConnect.bind(this);
    this.onConnect = async (connection, context) => {
      const requestId = context.request.headers.get("X-Request-Id");
      connection.setState({ requestId });
      await logTo(
        this.env,
        "info",
        "chat.socket.opened",
        { conversationId: this.name, requestId },
        this.logger,
      );
      return handleConnect(connection, context);
    };
  }

  /** Throws while an answer is being written. */
  private async waitForTurn(): Promise<void> {
    if (this.turns.size === 0) return;
    if (!(await this.waitUntilStable({ timeout: 500 }))) throw new TurnRefusedError(BUSY);
    // The answer has ended, and its usage is about to be written.
    for (let waited = 0; this.turns.size > 0 && waited < 500; waited += 10) await pause(10);
    // What is left was stopped before it began, so no model was called.
    for (const [requestId] of this.turns) {
      this.turns.delete(requestId);
      await releaseUsage(this.env, this.usageKey(requestId));
    }
  }

  private usageKey(requestId: string): string {
    return `${this.name}:${requestId}`;
  }

  /** Chooses the model for these messages and reserves what the answer may use. */
  private async reserve(
    requestId: string,
    setup: Setup,
    messages: ChatMessage[],
    connection?: Connection<{ requestId?: string }>,
  ): Promise<Turn> {
    const resolved = await resolveModel(this.db, setup.modelId, {
      hasImages: hasImage(messages),
    });
    if (resolved.imageProblem) throw new TurnRefusedError(resolved.imageProblem);
    const { candidates } = budgetOf(resolved);
    const tokens = estimate(messages, resolved, setup);
    const result = await reserveUsage(
      this.env,
      {
        requestId: this.usageKey(requestId),
        conversationId: this.name,
        modelId: resolved.model.id,
        tokens,
        costMicros:
          Math.max(...candidates.map((row) => costOf(row, tokens))) +
          reservedForSearches(searchesFor(resolved.model, resolved.settings), resolved.model),
      },
      usageLimits(resolved.settings),
    );
    if (result === "guest-limit") throw new TurnRefusedError(GUEST_LIMIT);
    if (result === "user-limit") throw new TurnRefusedError(USER_LIMIT);
    if (result === "model-limit") {
      throw new TurnRefusedError(
        `${resolved.model.label} has reached its limit for today. It starts again at midnight UTC.`,
      );
    }
    if (result === "site-limit") {
      this.ctx.waitUntil(this.alertSiteLimit());
      throw new TurnRefusedError(SITE_LIMIT);
    }
    // After a restart the framework repeats a turn that was cut off. Its reservation still stands.
    if (result === "known" && connection) throw new TurnRefusedError(NOT_ACCEPTED);

    const turn: Turn = {
      startedAt: Date.now(),
      reserved: tokens,
      models: candidates,
      connectionRequestId: connection?.state?.requestId,
    };
    this.turns.set(requestId, turn);
    return turn;
  }

  /** Once a day. */
  private async alertSiteLimit(): Promise<void> {
    if (await isWithinRate(this.env, `alert:site-limit:${dayOf(Date.now())}`, 1, DAY_MS)) {
      await sendAlert(this.env, "The site has reached its daily cost limit. New messages wait.");
    }
  }

  /** Returns the frame to handle. Throws when the request does not fit the transcript. */
  private async acceptRequest(
    connection: Connection,
    body: ChatRequestBody,
    requestId: string,
  ): Promise<string> {
    const messages = this.messages as ChatMessage[];
    const known = (id: string) => messages.findIndex((message) => message.id === id);

    const conversation = await this.env.DB.prepare(
      `SELECT user_id, model_id FROM conversations WHERE ${MAY_ANSWER}`,
    )
      .bind(Date.now(), this.name)
      .first<{ user_id: string; model_id: string | null }>();
    if (!conversation) throw new TurnRefusedError(NOT_ALLOWED);
    if (!(await maySend(this.env, conversation.user_id))) throw new TurnRefusedError(TOO_FAST);
    await this.waitForTurn();
    const setup = await setupOf(this.env, this.name, conversation.model_id);

    // Reserved before anything is saved or removed, so a refused message changes nothing.
    const reserve = (kept: ChatMessage[]) => this.reserve(requestId, setup, kept, connection);
    const release = async () => {
      this.turns.delete(requestId);
      await releaseUsage(this.env, this.usageKey(requestId));
    };

    if (body.trigger === "regenerate-message") {
      const index = known(body.messageId);
      const end = messages[index]?.role === "user" ? index + 1 : index;
      if (messages[end - 1]?.role !== "user") throw new TurnRefusedError(NOT_ACCEPTED);
      await reserve(messages.slice(0, end));
      try {
        await this.keepOnly(end, connection);
      } catch (error) {
        await release();
        throw error;
      }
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
    await reserve([...messages.slice(0, index), message]);
    try {
      const count = await markFiles(this.db, this.name, fileIds, "sent");
      if (count !== fileIds.length) throw new TurnRefusedError(FILE_GONE);
      if (body.replaces) await this.keepOnly(index, connection, fileIds);
    } catch (error) {
      await release();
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

  /** Every message as JSON, for the user's own copy of their data. */
  exportMessages(): string {
    return JSON.stringify(this.messages);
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
    const requestId = options?.requestId ?? crypto.randomUUID();
    const startedAt = Date.now();

    try {
      const { db } = this;
      // Read on every turn: a socket stays open after its user is banned, after
      // the conversation is deleted and after its model changes.
      const conversation = await this.env.DB.prepare(
        `UPDATE conversations SET updated_at = ?1 WHERE ${MAY_ANSWER} RETURNING model_id`,
      )
        .bind(startedAt, this.name)
        .first<{ model_id: string | null }>();
      if (!conversation) throw new TurnRefusedError(NOT_ALLOWED);
      // Also read on every turn, so that an edit of the agent applies to the next message.
      const setup = await setupOf(this.env, this.name, conversation.model_id);

      const messages = this.messages as ChatMessage[];
      // Only a turn that the framework repeats after a restart has none.
      const turn = this.turns.get(requestId) ?? (await this.reserve(requestId, setup, messages));

      const resolved = await resolveModel(db, setup.modelId, {
        hasImages: hasImage(messages),
      });
      const { model, fallbacks, unavailableModel, systemPrompt, imageProblem } = resolved;
      if (imageProblem) throw new TurnRefusedError(imageProblem);
      // Read once: this answer finishes on it, also when an admin saves another one meanwhile.
      const { connection } = await loadConnection(this.env);
      const languageModel = this.createModel(connection, model, fallbacks);
      const budget = budgetOf(resolved);
      turn.models = budget.candidates;
      const input = await toModelMessages(
        db,
        this.env.BUCKET,
        this.name,
        withoutSearches(messages),
        budget.documents,
      );
      const searches = canSearch(connection) ? searchesFor(model, resolved.settings) : 0;
      const search = searches > 0 ? webSearch(searches) : undefined;
      const cutFiles = input.cutFiles.length > 0 ? input.cutFiles : undefined;

      // The admin's prompt first, then the project's and the agent's instructions.
      const instructions = [
        systemPrompt,
        setup.instructions,
        input.hasDocuments && FILE_INSTRUCTIONS,
        search?.instructions,
      ]
        .filter(Boolean)
        .join("\n\n");

      let answeredBy = languageModel.modelId;
      const result = streamText({
        model: languageModel,
        instructions: instructions || undefined,
        // The instructions count toward the input budget too.
        messages: trimContext(input.messages, Math.max(1, budget.input - tokensOf(instructions))),
        abortSignal: options?.abortSignal,
        // Without a limit, Workers AI cuts an answer off after 256 tokens, reasoning included.
        maxOutputTokens: budget.output,
        tools: search?.tools,
        providerOptions: search?.providerOptions,
        // The default logs the whole error, prompt included.
        onError: ({ error }) => {
          turn.error = describeError(error);
        },
      });

      return result.toUIMessageStreamResponse<ChatMessage>({
        sendSources: true,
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
        onError: explainFailure,
      });
    } catch (error) {
      // onChatResponse does not run for a turn that fails before it streams.
      const turn = this.turns.get(requestId);
      this.turns.delete(requestId);
      const reason = describeError(error);
      await logTo(
        this.env,
        "error",
        "chat.turn.failed",
        {
          conversationId: this.name,
          requestId,
          connectionRequestId: turn?.connectionRequestId ?? null,
          latencyMs: Date.now() - startedAt,
          status: "error",
          error: reason,
        },
        this.logger,
      );
      if (turn) {
        const [model] = turn.models;
        await this.settle(requestId, {
          modelId: model.id,
          status: "error",
          isFallback: false,
          tokens: { input: 0, output: 0 },
          costMicros: 0,
          latencyMs: Date.now() - startedAt,
          error: reason,
        });
      }
      // The framework sends the message of what is thrown here to the browser.
      throw new Error(error instanceof TurnRefusedError ? error.message : ANSWER_FAILED);
    }
  }

  /** Writes what a turn used. When every try fails, its reservation counts until it expires. */
  private async settle(requestId: string, outcome: Omit<Outcome, "requestId">): Promise<void> {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await settleUsage(this.env, { requestId: this.usageKey(requestId), ...outcome });
        return;
      } catch (error) {
        await logTo(
          this.env,
          "error",
          "usage.write.failed",
          {
            conversationId: this.name,
            requestId,
            attempt,
            error: describeError(error),
          },
          this.logger,
        );
        await pause(attempt * 100);
      }
    }
  }

  protected async onChatResponse({ message, requestId, status }: ChatResponseResult) {
    const turn = this.turns.get(requestId);
    this.turns.delete(requestId);
    const metadata = message.metadata as MessageMetadata | undefined;

    // A stopped or failed answer has no token count, so use the size of what arrived.
    const written = message.parts.flatMap((part) =>
      part.type === "text" || part.type === "reasoning" ? part.text : [],
    );
    const hasOutput = written.length > 0;
    const isUnused = status === "error" && !hasOutput;
    const tokens: Tokens = {
      input: metadata?.inputTokens ?? (isUnused ? 0 : (turn?.reserved.input ?? 0)),
      output:
        metadata?.outputTokens ?? (hasOutput ? Math.ceil(bytesOf(written) / BYTES_PER_TOKEN) : 0),
    };
    const latencyMs = turn ? Date.now() - turn.startedAt : null;

    const fields = {
      conversationId: this.name,
      requestId,
      connectionRequestId: turn?.connectionRequestId ?? null,
      messageId: message.id,
      modelId: metadata?.modelId ?? null,
      inputTokens: metadata?.inputTokens ?? null,
      outputTokens: metadata?.outputTokens ?? null,
      latencyMs,
      status,
    };
    const error = status === "error" ? (turn?.error ?? "unknown") : undefined;
    if (error) {
      await logTo(this.env, "error", "chat.turn.failed", { ...fields, error }, this.logger);
    } else {
      await logTo(this.env, "info", "chat.turn.ended", fields, this.logger);
    }

    if (turn) {
      const answeredBy =
        turn.models.find(({ providerModelId }) => providerModelId === metadata?.modelId) ??
        turn.models[0];
      await this.settle(requestId, {
        modelId: answeredBy.id,
        status,
        isFallback: answeredBy !== turn.models[0],
        tokens,
        costMicros: costOf(answeredBy, tokens) + searchFee(message.parts as ChatMessage["parts"]),
        latencyMs: latencyMs ?? 0,
        error,
      });
    }
    // Not awaited: the answer is finished, whatever becomes of the title or the memory.
    if (status === "completed") {
      const post = this.postTurn(requestId);
      this.ctx.waitUntil(nameConversation(post));
      this.ctx.waitUntil(saveMemories(post));
    }
  }

  /** What the work after this answer needs of the chat. */
  private postTurn(requestId: string): PostTurn {
    return {
      env: this.env,
      db: this.db,
      conversationId: this.name,
      requestId,
      messages: this.messages as ChatMessage[],
      createModel: this.createModel,
      logger: this.logger,
      broadcast: (payload) => this.broadcast(payload),
    };
  }
}
