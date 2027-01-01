import { type ChatMessage, MEMORY_FRAME, TITLE_FRAME } from "@chatbot-ai/shared/schemas";
import { loadConnection } from "./connection";
import { type log, logTo } from "./log";
import { writeMemories } from "./memory";
import { describeError, type getModel } from "./models";
import { storeOf } from "./projects";
import { type Db, resolveTitleModel } from "./resolve-model";
import { writeTitle } from "./title";
import type { Env } from "./types";
import { costOf, recordAppCall, recordTitle } from "./usage";

/** What the work after an answer needs of the chat that ran it. */
export interface PostTurn {
  env: Env;
  db: Db;
  conversationId: string;
  requestId: string;
  /** The messages as they were when the answer ended. */
  messages: ChatMessage[];
  createModel: typeof getModel;
  logger: Pick<typeof log, "info" | "error">;
  broadcast: (payload: string) => void;
}

/** Gives an untitled conversation a title. A failure is only logged. */
export async function nameConversation({
  env,
  db,
  conversationId,
  requestId,
  messages,
  createModel,
  logger,
  broadcast,
}: PostTurn): Promise<void> {
  const startedAt = Date.now();
  const fields = { conversationId, requestId };
  try {
    const row = await env.DB.prepare(
      "SELECT 1 FROM conversations WHERE id = ? AND title IS NULL AND deleted_at IS NULL",
    )
      .bind(conversationId)
      .first();
    if (!row) return;

    const model = await resolveTitleModel(db);
    const { connection } = await loadConnection(env);
    const { title, icon, tokens } = await writeTitle(createModel(connection, model), messages);
    await recordTitle(
      env,
      {
        requestId: `${conversationId}:${requestId}:title`,
        conversationId,
        modelId: model.id,
        tokens,
        costMicros: costOf(model, tokens),
      },
      Date.now() - startedAt,
    );
    if (!title) throw new Error("Empty title");
    // The user may have named it in the meantime.
    const saved = await env.DB.prepare(
      "UPDATE conversations SET title = ?, icon = ? WHERE id = ? AND title IS NULL RETURNING id",
    )
      .bind(title, icon, conversationId)
      .first();
    if (saved) broadcast(JSON.stringify({ type: TITLE_FRAME, title, icon }));
    await logTo(
      env,
      "info",
      "chat.title.ended",
      {
        ...fields,
        modelId: model.providerModelId,
        latencyMs: Date.now() - startedAt,
      },
      logger,
    );
  } catch (error) {
    await logTo(
      env,
      "error",
      "chat.title.failed",
      { ...fields, error: describeError(error) },
      logger,
    );
  }
}

/** Saves what the answer taught about the project. A failure is only logged. */
export async function saveMemories({
  env,
  db,
  conversationId,
  requestId,
  messages,
  createModel,
  logger,
  broadcast,
}: PostTurn): Promise<void> {
  const startedAt = Date.now();
  const fields = { conversationId, requestId };
  try {
    // Read again: the chat may have left its project, or the project may be deleted.
    const row = await env.DB.prepare(
      `SELECT projects.id AS projectId FROM conversations
       JOIN projects ON projects.id = conversations.project_id
         AND projects.user_id = conversations.user_id
         AND projects.deleted_at IS NULL
       WHERE conversations.id = ? AND conversations.deleted_at IS NULL
         AND projects.uses_memory = 1`,
    )
      .bind(conversationId)
      .first<{ projectId: string }>();
    if (!row) return;

    const model = await resolveTitleModel(db);
    const { connection } = await loadConnection(env);
    const { texts, tokens } = await writeMemories(createModel(connection, model), messages);
    // The call cost the same whether or not it found a fact.
    await recordAppCall(
      env,
      "memory",
      {
        requestId: `${conversationId}:${requestId}:memory`,
        conversationId,
        modelId: model.id,
        tokens,
        costMicros: costOf(model, tokens),
      },
      Date.now() - startedAt,
    );
    if (texts.length === 0) return;

    const now = Date.now();
    const memories = texts.map((text, index) => ({
      id: crypto.randomUUID(),
      text,
      sourceConversationId: conversationId,
      createdAt: now + index,
    }));
    // False once the project is deleted: nothing may outlive it.
    if (!(await storeOf(env, row.projectId).addMemories(memories))) return;
    // Every tab shows "Memory updated", and can undo it.
    broadcast(
      JSON.stringify({
        type: MEMORY_FRAME,
        projectId: row.projectId,
        memories: memories.map(({ id, text }) => ({ id, text })),
      }),
    );
    await logTo(
      env,
      "info",
      "chat.memory.ended",
      {
        ...fields,
        count: memories.length,
        modelId: model.providerModelId,
        latencyMs: Date.now() - startedAt,
      },
      logger,
    );
  } catch (error) {
    await logTo(
      env,
      "error",
      "chat.memory.failed",
      { ...fields, error: describeError(error) },
      logger,
    );
  }
}
