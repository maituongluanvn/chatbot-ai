import {
  account,
  agents,
  conversations,
  documents,
  files,
  knowledgeBases,
  projects,
  usageDaily,
  user,
} from "@chatbot-ai/db/schema";
import { getAgentByName } from "agents";
import { and, asc, eq, isNull } from "drizzle-orm";
import { log } from "./log";
import { storeOf } from "./projects";
import type { Db } from "./resolve-model";
import type { Env } from "./types";

/**
 * Everything the app holds about a user, as JSON. The messages are read one conversation at
 * a time while the browser downloads, so a long history does not fill the memory.
 */
export async function exportAccount(db: Db, env: Env, userId: string): Promise<ReadableStream> {
  const [[profile], accounts, uploads, usage, assistants, folders, bases, docs, chats] =
    await db.batch([
      db
        .select({
          name: user.name,
          email: user.email,
          image: user.image,
          createdAt: user.createdAt,
        })
        .from(user)
        .where(eq(user.id, userId)),
      db
        .select({ provider: account.providerId, accountId: account.accountId })
        .from(account)
        .where(eq(account.userId, userId)),
      db
        .select({
          id: files.id,
          conversationId: files.conversationId,
          name: files.name,
          mime: files.mime,
          size: files.size,
          createdAt: files.createdAt,
        })
        .from(files)
        .where(eq(files.userId, userId)),
      db
        .select({
          day: usageDaily.day,
          model: usageDaily.modelId,
          messages: usageDaily.messages,
          tokens: usageDaily.tokens,
        })
        .from(usageDaily)
        .where(eq(usageDaily.userId, userId)),
      db
        .select({
          id: agents.id,
          name: agents.name,
          icon: agents.icon,
          description: agents.description,
          instructions: agents.instructions,
          starters: agents.starters,
          modelId: agents.modelId,
          createdAt: agents.createdAt,
          updatedAt: agents.updatedAt,
        })
        .from(agents)
        .where(eq(agents.userId, userId))
        .orderBy(asc(agents.createdAt)),
      db
        .select({
          id: projects.id,
          name: projects.name,
          archivedAt: projects.archivedAt,
          createdAt: projects.createdAt,
        })
        .from(projects)
        .where(and(eq(projects.userId, userId), isNull(projects.deletedAt)))
        .orderBy(asc(projects.createdAt)),
      db
        .select({
          id: knowledgeBases.id,
          name: knowledgeBases.name,
          createdAt: knowledgeBases.createdAt,
          updatedAt: knowledgeBases.updatedAt,
        })
        .from(knowledgeBases)
        .where(and(eq(knowledgeBases.userId, userId), isNull(knowledgeBases.deletedAt)))
        .orderBy(asc(knowledgeBases.createdAt)),
      db
        .select({
          id: documents.id,
          knowledgeBaseId: documents.knowledgeBaseId,
          name: documents.name,
          mime: documents.mime,
          size: documents.size,
          status: documents.status,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(and(eq(documents.userId, userId), isNull(documents.deletedAt)))
        .orderBy(asc(documents.createdAt)),
      db
        .select({
          id: conversations.id,
          title: conversations.title,
          agentId: conversations.agentId,
          projectId: conversations.projectId,
          createdAt: conversations.createdAt,
          updatedAt: conversations.updatedAt,
        })
        .from(conversations)
        .where(and(eq(conversations.userId, userId), isNull(conversations.deletedAt)))
        .orderBy(asc(conversations.createdAt)),
    ]);
  const head = {
    exportedAt: new Date(),
    profile,
    signIn: accounts,
    files: uploads.map((file) => ({ ...file, path: `/api/files/${file.id}` })),
    usage,
    agents: assistants,
    // The instructions are in each project's own store, never in D1.
    projects: await Promise.all(
      folders.map(async (project) => ({
        ...project,
        ...(await storeOf(env, project.id).exportData()),
      })),
    ),
    // Only the names and the state: the files and their passages are not in D1 (rule 1).
    knowledgeBases: bases.map((base) => ({
      ...base,
      documents: docs.filter((document) => document.knowledgeBaseId === base.id),
    })),
  };

  const encoder = new TextEncoder();
  let next = -1;
  return new ReadableStream({
    async pull(controller) {
      const chat = chats[next];
      if (next === -1) {
        controller.enqueue(
          encoder.encode(`${JSON.stringify(head).slice(0, -1)},"conversations":[`),
        );
      } else if (chat) {
        // Null says that these messages are missing here, not that there are none.
        const messages = await getAgentByName(env.ChatAgent, chat.id)
          .then((agent) => agent.exportMessages())
          .catch((error) => {
            log.error("account.export.failed", {
              conversationId: chat.id,
              error: error instanceof Error ? error.name : typeof error,
            });
            return "null";
          });
        const start = JSON.stringify(chat).slice(0, -1);
        controller.enqueue(
          encoder.encode(`${next > 0 ? "," : ""}${start},"messages":${messages}}`),
        );
      } else {
        controller.enqueue(encoder.encode("]}"));
        controller.close();
      }
      next += 1;
    },
  });
}

/** Sessions hold an IP address, and Better Auth keeps them after they end. */
export const clearOldSessions = ({ DB }: Pick<Env, "DB">, now = Date.now()) =>
  DB.prepare("DELETE FROM session WHERE expires_at < ?").bind(now).run();

/** Whoever used it. Keeps the site's sums right after an account is gone. */
const DELETED_USER = "deleted";

/**
 * Removes the account at once, in one batch, and marks its chats and projects as deleted.
 * Returns their IDs, whose messages, files and stores still have to be cleared, or null for a
 * wrong address.
 */
export async function deleteAccount(
  { DB }: Pick<Env, "DB">,
  userId: string,
  email: string,
): Promise<{ conversations: string[]; projects: string[]; knowledgeBases: string[] } | null> {
  const row = await DB.prepare("SELECT email FROM user WHERE id = ?")
    .bind(userId)
    .first<{ email: string }>();
  if (row?.email.toLowerCase() !== email.trim().toLowerCase()) return null;
  return removeUser({ DB }, userId);
}

/** Removes a user at once, in one batch. The caller clears the chats and projects it returns. */
export async function removeUser(
  { DB }: Pick<Env, "DB">,
  userId: string,
): Promise<{ conversations: string[]; projects: string[]; knowledgeBases: string[] }> {
  const [chats, folders, bases] = await DB.batch<{ id: string }>(removalOf({ DB }, userId));
  return {
    conversations: chats.results.map(({ id }) => id),
    projects: folders.results.map(({ id }) => id),
    knowledgeBases: bases.results.map(({ id }) => id),
  };
}

/**
 * The statements that remove a user, for a batch. The first three return the IDs of the chats,
 * projects and knowledge bases that still have to be cleared.
 */
export function removalOf({ DB }: Pick<Env, "DB">, userId: string): D1PreparedStatement[] {
  const run = (sql: string, ...values: unknown[]) => DB.prepare(sql).bind(userId, ...values);
  return [
    run(
      `UPDATE conversations SET deleted_at = COALESCE(deleted_at, ?2) WHERE user_id = ?1
       RETURNING id`,
      Date.now(),
    ),
    run(
      `UPDATE projects SET deleted_at = COALESCE(deleted_at, ?2) WHERE user_id = ?1
       RETURNING id`,
      Date.now(),
    ),
    run(
      `UPDATE knowledge_bases SET deleted_at = COALESCE(deleted_at, ?2) WHERE user_id = ?1
       RETURNING id`,
      Date.now(),
    ),
    run(
      `INSERT INTO usage_daily (day, user_id, model_id, messages, failures, tokens, cost_micros)
       SELECT day, ?2, model_id, messages, failures, tokens, cost_micros
       FROM usage_daily WHERE user_id = ?1
       ON CONFLICT (day, user_id, model_id) DO UPDATE SET
         messages = messages + excluded.messages, failures = failures + excluded.failures,
         tokens = tokens + excluded.tokens, cost_micros = cost_micros + excluded.cost_micros`,
      DELETED_USER,
    ),
    run("DELETE FROM usage_daily WHERE user_id = ?1"),
    // The sums have the finished ones. An answer that is still running reports back later.
    run("DELETE FROM usage_events WHERE user_id = ?1 AND status <> 'reserved'"),
    run(
      "UPDATE usage_events SET user_id = ?2, conversation_id = '' WHERE user_id = ?1",
      DELETED_USER,
    ),
    run("DELETE FROM user_quotas WHERE user_id = ?1"),
    run("DELETE FROM agents WHERE user_id = ?1"),
    run("DELETE FROM rate_limit WHERE substr(key, instr(key, ':') + 1) = ?1"),
    run("DELETE FROM session WHERE user_id = ?1"),
    run("DELETE FROM account WHERE user_id = ?1"),
    run("DELETE FROM user WHERE id = ?1"),
  ];
}
