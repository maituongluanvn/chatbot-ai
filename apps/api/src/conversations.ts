import {
  conversations,
  files,
  knowledgeBases,
  models,
  projects,
  type schema,
} from "@chatbot-ai/db/schema";
import {
  type Conversation,
  type ConversationPage,
  ConversationSchema,
  type UpdateConversation,
} from "@chatbot-ai/shared/schemas";
import { getAgentByName } from "agents";
import { and, desc, eq, exists, isNull, lt, or, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { deleteFiles } from "./files";
import { log } from "./log";
import { DEFAULT_MODEL_ID } from "./models";
import type { Env } from "./types";

type Db = DrizzleD1Database<typeof schema>;
type Row = typeof conversations.$inferSelect;

const RETRY_AFTER_MS = 60_000;
const RETRY_BATCH = 50;

const toConversation = ({
  id,
  title,
  icon,
  modelId,
  agentId,
  projectId,
  knowledgeBaseId,
  createdAt,
  updatedAt,
}: Row): Conversation => ({
  id,
  title,
  icon: ConversationSchema.shape.icon.parse(icon),
  modelId: modelId === DEFAULT_MODEL_ID ? null : modelId,
  agentId,
  projectId,
  knowledgeBaseId,
  createdAt: createdAt.getTime(),
  updatedAt: updatedAt.getTime(),
});

/** Every query for one conversation goes through this, so none can forget the owner. */
const ownedBy = (userId: string, id: string) =>
  and(eq(conversations.id, id), eq(conversations.userId, userId), isNull(conversations.deletedAt));

export async function isOwner(db: Db, userId: string, id: string): Promise<boolean> {
  const row = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(ownedBy(userId, id))
    .get();
  return row !== undefined;
}

/** A project of this user's that is not deleted or archived. */
const isOpenProject = (db: Db, userId: string, projectId: string) =>
  exists(
    db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, projectId),
          eq(projects.userId, userId),
          isNull(projects.deletedAt),
          isNull(projects.archivedAt),
        ),
      ),
  );

/**
 * Null when the account was deleted while the request was on its way, or when the agent or the
 * project is not this user's. All are checked in the statement itself.
 */
export async function createConversation(
  db: Db,
  userId: string,
  { agentId = null, projectId = null }: { agentId?: string | null; projectId?: string | null } = {},
): Promise<Conversation | null> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const { meta } = await db.run(
    sql`INSERT INTO conversations (id, user_id, agent_id, project_id, created_at, updated_at)
        SELECT ${id}, ${userId}, ${agentId}, ${projectId}, ${now}, ${now}
        WHERE EXISTS (SELECT 1 FROM user WHERE id = ${userId})
          AND (${agentId} IS NULL OR EXISTS (
            SELECT 1 FROM agents
            WHERE id = ${agentId} AND user_id = ${userId}
          ))
          AND (${projectId} IS NULL OR EXISTS (
            SELECT 1 FROM projects
            WHERE id = ${projectId} AND user_id = ${userId}
              AND deleted_at IS NULL AND archived_at IS NULL
          ))`,
  );
  return meta.changes > 0
    ? {
        id,
        title: null,
        icon: null,
        modelId: null,
        agentId,
        projectId,
        knowledgeBaseId: null,
        createdAt: now,
        updatedAt: now,
      }
    : null;
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/** Newest first. The cursor is the last row's time and ID, so equal times lose nothing. */
export async function listConversations(
  db: Db,
  userId: string,
  {
    q,
    projectId,
    cursor,
    limit,
  }: { q?: string; projectId?: string; cursor?: { updatedAt: number; id: string }; limit: number },
): Promise<ConversationPage> {
  const before = cursor && new Date(cursor.updatedAt);
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        isNull(conversations.deletedAt),
        q ? sql`${conversations.title} LIKE ${`%${escapeLike(q)}%`} ESCAPE '\\'` : undefined,
        projectId ? eq(conversations.projectId, projectId) : undefined,
        before &&
          or(
            lt(conversations.updatedAt, before),
            and(eq(conversations.updatedAt, before), lt(conversations.id, cursor.id)),
          ),
      ),
    )
    .orderBy(desc(conversations.updatedAt), desc(conversations.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit).map(toConversation);
  const last = page.at(-1);
  return {
    conversations: page,
    nextCursor: rows.length > limit && last ? `${last.updatedAt}_${last.id}` : null,
  };
}

/** Returns null when the conversation is not this user's. */
export async function getConversation(
  db: Db,
  userId: string,
  id: string,
): Promise<Conversation | null> {
  const row = await db.select().from(conversations).where(ownedBy(userId, id)).get();
  return row ? toConversation(row) : null;
}

/**
 * Returns null when nothing changed: not this user's conversation, not an enabled model, or not
 * an open project of this user's.
 */
export async function updateConversation(
  db: Db,
  userId: string,
  id: string,
  { title, modelId, projectId, knowledgeBaseId }: UpdateConversation,
): Promise<Conversation | null> {
  const isEnabled =
    typeof modelId === "string"
      ? exists(
          db
            .select({ id: models.id })
            .from(models)
            .where(and(eq(models.id, modelId), eq(models.enabled, true))),
        )
      : undefined;
  const isProject =
    typeof projectId === "string" ? isOpenProject(db, userId, projectId) : undefined;
  const isKnowledgeBase =
    typeof knowledgeBaseId === "string"
      ? exists(
          db
            .select({ id: knowledgeBases.id })
            .from(knowledgeBases)
            .where(
              and(
                eq(knowledgeBases.id, knowledgeBaseId),
                eq(knowledgeBases.userId, userId),
                isNull(knowledgeBases.deletedAt),
              ),
            ),
        )
      : undefined;
  const row = await db
    .update(conversations)
    .set({ title, modelId, projectId, knowledgeBaseId })
    .where(and(ownedBy(userId, id), isEnabled, isProject, isKnowledgeBase))
    .returning()
    .get();
  return row ? toConversation(row) : null;
}

/** Hides the conversation at once. finishDelete does the rest. */
export async function markDeleted(db: Db, userId: string, id: string): Promise<boolean> {
  const row = await db
    .update(conversations)
    .set({ deletedAt: new Date() })
    .where(ownedBy(userId, id))
    .returning({ id: conversations.id })
    .get();
  return row !== undefined;
}

/** Only for a conversation already marked as deleted. Safe to repeat. */
export async function finishDelete(db: Db, env: Env, id: string): Promise<void> {
  await deleteFiles(db, env, eq(files.conversationId, id));
  const agent = await getAgentByName(env.ChatAgent, id);
  try {
    await agent.clearStorage();
  } catch (error) {
    // The agent stops itself when it is done, and that can cut off its reply. Ask the next
    // instance. If messages are left, keep the row, so the scheduled job tries again.
    const restarted = await getAgentByName(env.ChatAgent, id);
    if ((await restarted.countMessages()) > 0) throw error;
  }
  await db.delete(conversations).where(eq(conversations.id, id));
}

/** Scheduled: finishes deletes that were interrupted. One failure does not stop the rest. */
export async function retryDeletes(
  db: Db,
  env: Env,
  now = Date.now(),
): Promise<{ finished: number; failed: number }> {
  const rows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(lt(conversations.deletedAt, new Date(now - RETRY_AFTER_MS)))
    .orderBy(conversations.deletedAt)
    .limit(RETRY_BATCH);

  let failed = 0;
  for (const { id } of rows) {
    try {
      await finishDelete(db, env, id);
    } catch (error) {
      failed += 1;
      log.error("conversation.delete.failed", {
        conversationId: id,
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }
  return { finished: rows.length - failed, failed };
}

/** Only for conversations already marked as deleted. The scheduled job retries a failure. */
export async function clearConversations(db: Db, env: Env, ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await finishDelete(db, env, id);
    } catch (error) {
      log.error("conversation.delete.failed", {
        conversationId: id,
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }
}
