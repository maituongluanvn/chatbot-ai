import { agents, models } from "@chatbot-ai/db/schema";
import {
  type Agent,
  AgentSchema,
  type CreateAgent,
  MAX_AGENTS,
  type UpdateAgent,
} from "@chatbot-ai/shared/schemas";
import { and, desc, eq, exists, isNull, sql } from "drizzle-orm";
import type { Db } from "./resolve-model";
import type { Env } from "./types";

type Row = typeof agents.$inferSelect;

const toAgent = (row: Row): Agent => ({
  id: row.id,
  name: row.name,
  icon: AgentSchema.shape.icon.parse(row.icon),
  description: row.description,
  instructions: row.instructions,
  starters: row.starters,
  modelId: row.modelId,
  createdAt: row.createdAt.getTime(),
  updatedAt: row.updatedAt.getTime(),
});

/** Every query for one agent goes through this, so none can forget the owner. */
const ownedBy = (userId: string, id: string) =>
  and(eq(agents.id, id), eq(agents.userId, userId), isNull(agents.deletedAt));

const isEnabled = (db: Db, modelId: string) =>
  exists(
    db
      .select({ id: models.id })
      .from(models)
      .where(and(eq(models.id, modelId), eq(models.enabled, true))),
  );

export async function listAgents(db: Db, userId: string): Promise<Agent[]> {
  const rows = await db
    .select()
    .from(agents)
    .where(and(eq(agents.userId, userId), isNull(agents.deletedAt)))
    .orderBy(desc(agents.updatedAt), desc(agents.id));
  return rows.map(toAgent);
}

/** Returns null when the agent is not this user's. */
export async function getAgent(db: Db, userId: string, id: string): Promise<Agent | null> {
  const row = await db.select().from(agents).where(ownedBy(userId, id)).get();
  return row ? toAgent(row) : null;
}

export async function ownsAgent(db: Db, userId: string, id: string): Promise<boolean> {
  const row = await db.select({ id: agents.id }).from(agents).where(ownedBy(userId, id)).get();
  return row !== undefined;
}

export type CreateRefusal = "no-user" | "limit" | "model";

/** The limit and the model are checked in the statement itself, so parallel requests agree. */
export async function createAgent(
  db: Db,
  userId: string,
  input: CreateAgent,
): Promise<Agent | CreateRefusal> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const starters = JSON.stringify(input.starters);
  const { meta } = await db.run(
    sql`INSERT INTO agents
          (id, user_id, name, icon, description, instructions, starters, model_id, created_at, updated_at)
        SELECT ${id}, ${userId}, ${input.name}, ${input.icon}, ${input.description},
          ${input.instructions}, ${starters}, ${input.modelId}, ${now}, ${now}
        WHERE EXISTS (SELECT 1 FROM user WHERE id = ${userId})
          AND (SELECT COUNT(*) FROM agents WHERE user_id = ${userId} AND deleted_at IS NULL) < ${MAX_AGENTS}
          AND (${input.modelId} IS NULL
            OR EXISTS (SELECT 1 FROM models WHERE id = ${input.modelId} AND enabled = 1))`,
  );
  if (meta.changes > 0) {
    return { id, ...input, createdAt: now, updatedAt: now };
  }
  if (input.modelId !== null) {
    const model = await db
      .select({ id: models.id })
      .from(models)
      .where(and(eq(models.id, input.modelId), eq(models.enabled, true)))
      .get();
    if (!model) return "model";
  }
  const user = await db.run(sql`SELECT 1 FROM user WHERE id = ${userId}`);
  return user.results.length > 0 ? "limit" : "no-user";
}

/** Returns null when nothing changed: not this user's agent, or not an enabled model. */
export async function updateAgent(
  db: Db,
  userId: string,
  id: string,
  change: UpdateAgent,
): Promise<Agent | null> {
  const { modelId } = change;
  const row = await db
    .update(agents)
    .set({ ...change, updatedAt: new Date() })
    .where(
      and(ownedBy(userId, id), typeof modelId === "string" ? isEnabled(db, modelId) : undefined),
    )
    .returning()
    .get();
  return row ? toAgent(row) : null;
}

/**
 * Its chats stay, and go on without it. Only the name and icon are kept, so that those chats
 * can still say who answered there.
 */
export async function deleteAgent(db: Db, userId: string, id: string): Promise<boolean> {
  const row = await db
    .update(agents)
    .set({ deletedAt: new Date(), description: "", instructions: "", starters: [], modelId: null })
    .where(ownedBy(userId, id))
    .returning({ id: agents.id })
    .get();
  return row !== undefined;
}

export interface ConversationAgent {
  instructions: string;
  modelId: string | null;
}

/** The agent of a conversation, when it has one that is not deleted. */
export const agentOf = ({ DB }: Pick<Env, "DB">, conversationId: string) =>
  DB.prepare(
    `SELECT agents.instructions, agents.model_id AS modelId
     FROM conversations JOIN agents
       ON agents.id = conversations.agent_id AND agents.user_id = conversations.user_id
     WHERE conversations.id = ? AND agents.deleted_at IS NULL`,
  )
    .bind(conversationId)
    .first<ConversationAgent>();
