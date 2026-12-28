import { conversations, projects } from "@chatbot-ai/db/schema";
import {
  MAX_PROJECTS,
  type Memory,
  type Project,
  type ProjectDetail,
  type UpdateProject,
} from "@chatbot-ai/shared/schemas";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { log } from "./log";
import type { Db } from "./resolve-model";
import type { Env } from "./types";

type Row = typeof projects.$inferSelect;

const RETRY_AFTER_MS = 60_000;
const RETRY_BATCH = 50;

const toProject = (row: Row): Project => ({
  id: row.id,
  name: row.name,
  usesMemory: row.usesMemory,
  archivedAt: row.archivedAt?.getTime() ?? null,
  createdAt: row.createdAt.getTime(),
  updatedAt: row.updatedAt.getTime(),
});

/** Every query for one project goes through this, so none can forget the owner. */
const ownedBy = (userId: string, id: string) =>
  and(eq(projects.id, id), eq(projects.userId, userId), isNull(projects.deletedAt));

export const storeOf = (env: Pick<Env, "ProjectStore">, id: string) =>
  env.ProjectStore.get(env.ProjectStore.idFromName(id));

/** Archived ones too: the app shows them apart. */
export async function listProjects(db: Db, userId: string): Promise<Project[]> {
  const rows = await db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, userId), isNull(projects.deletedAt)))
    .orderBy(desc(projects.updatedAt), desc(projects.id));
  return rows.map(toProject);
}

/** "missing" also for someone else's project. */
export async function projectState(
  db: Db,
  userId: string,
  id: string,
): Promise<"open" | "archived" | "missing"> {
  const row = await db
    .select({ archivedAt: projects.archivedAt })
    .from(projects)
    .where(ownedBy(userId, id))
    .get();
  if (!row) return "missing";
  return row.archivedAt ? "archived" : "open";
}

/** Returns null when the project is not this user's. Only then is its store asked. */
export async function getProject(
  db: Db,
  env: Env,
  userId: string,
  id: string,
): Promise<ProjectDetail | null> {
  const row = await db.select().from(projects).where(ownedBy(userId, id)).get();
  if (!row) return null;
  return { ...toProject(row), instructions: await storeOf(env, id).getInstructions() };
}

export type CreateRefusal = "no-user" | "limit";

/** The limit is checked in the statement itself, so parallel requests agree. */
export async function createProject(
  db: Db,
  userId: string,
  name: string,
): Promise<Project | CreateRefusal> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const { meta } = await db.run(
    sql`INSERT INTO projects (id, user_id, name, created_at, updated_at)
        SELECT ${id}, ${userId}, ${name}, ${now}, ${now}
        WHERE EXISTS (SELECT 1 FROM user WHERE id = ${userId})
          AND (SELECT COUNT(*) FROM projects WHERE user_id = ${userId} AND deleted_at IS NULL) < ${MAX_PROJECTS}`,
  );
  if (meta.changes > 0) {
    return { id, name, usesMemory: true, archivedAt: null, createdAt: now, updatedAt: now };
  }
  const user = await db.run(sql`SELECT 1 FROM user WHERE id = ${userId}`);
  return user.results.length > 0 ? "limit" : "no-user";
}

/** Returns null when the project is not this user's. The instructions go to its store. */
export async function updateProject(
  db: Db,
  env: Env,
  userId: string,
  id: string,
  { name, archived, instructions, usesMemory }: UpdateProject,
): Promise<ProjectDetail | null> {
  // Archiving again keeps the first time.
  const archivedAt =
    archived === undefined
      ? undefined
      : archived
        ? sql`COALESCE(${projects.archivedAt}, ${Date.now()})`
        : null;
  const row = await db
    .update(projects)
    .set({ name, archivedAt, usesMemory, updatedAt: new Date() })
    .where(ownedBy(userId, id))
    .returning()
    .get();
  if (!row) return null;
  const store = storeOf(env, id);
  // A store that a delete has cleared refuses the write, so a late one cannot outlive the
  // project. The project is gone for the user then.
  if (instructions !== undefined && !(await store.setInstructions(instructions))) return null;
  return { ...toProject(row), instructions: await store.getInstructions() };
}

/** The project's memories, newest first. Null when it is not this user's. */
export async function listProjectMemories(
  db: Db,
  env: Env,
  userId: string,
  id: string,
): Promise<Memory[] | null> {
  if ((await projectState(db, userId, id)) === "missing") return null;
  return storeOf(env, id).listMemories();
}

/** Null when the project is not this user's, or the memory is gone. */
export async function updateProjectMemory(
  db: Db,
  env: Env,
  userId: string,
  id: string,
  memoryId: string,
  text: string,
): Promise<Memory | null> {
  if ((await projectState(db, userId, id)) === "missing") return null;
  const store = storeOf(env, id);
  // "cleared" says that a delete got there first, so the project is gone for the user.
  if ((await store.updateMemory(memoryId, text)) !== "saved") return null;
  return (await store.listMemories()).find((memory) => memory.id === memoryId) ?? null;
}

/** True when there was one to remove. False also when the project is not this user's. */
export async function deleteProjectMemory(
  db: Db,
  env: Env,
  userId: string,
  id: string,
  memoryId: string,
): Promise<boolean> {
  if ((await projectState(db, userId, id)) === "missing") return false;
  return storeOf(env, id).deleteMemory(memoryId);
}

/**
 * Hides the project at once, and moves its chats out of it or marks them as deleted, in one
 * batch. Returns the IDs of chats to delete, or null when it is not this user's project.
 * finishProjectDelete does the rest.
 */
export async function markProjectDeleted(
  { DB }: Pick<Env, "DB">,
  userId: string,
  id: string,
  chats: "move-out" | "delete",
): Promise<string[] | null> {
  const now = Date.now();
  // The second statement runs only for a project of this user's that the first one marked.
  const marked = `EXISTS (SELECT 1 FROM projects WHERE id = ?1 AND user_id = ?2 AND deleted_at = ?3)`;
  const [project, moved] = await DB.batch<{ id: string }>([
    DB.prepare(
      `UPDATE projects SET deleted_at = ?3
       WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL RETURNING id`,
    ).bind(id, userId, now),
    DB.prepare(
      chats === "delete"
        ? `UPDATE conversations SET deleted_at = COALESCE(deleted_at, ?3)
           WHERE project_id = ?1 AND user_id = ?2 AND ${marked} RETURNING id`
        : `UPDATE conversations SET project_id = NULL
           WHERE project_id = ?1 AND user_id = ?2 AND ${marked} RETURNING id`,
    ).bind(id, userId, now),
  ]);
  if (project.results.length === 0) return null;
  return chats === "delete" ? moved.results.map((row) => row.id) : [];
}

/** Only for a project already marked as deleted. Safe to repeat. */
export async function finishProjectDelete(db: Db, env: Env, id: string): Promise<void> {
  // A chat that the project lost no longer reads it, whatever is left.
  await db.update(conversations).set({ projectId: null }).where(eq(conversations.projectId, id));
  await storeOf(env, id).clear();
  await db.delete(projects).where(eq(projects.id, id));
}

/** Scheduled: finishes deletes that were interrupted. One failure does not stop the rest. */
export async function retryProjectDeletes(
  db: Db,
  env: Env,
  now = Date.now(),
): Promise<{ finished: number; failed: number }> {
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .where(lt(projects.deletedAt, new Date(now - RETRY_AFTER_MS)))
    .orderBy(projects.deletedAt)
    .limit(RETRY_BATCH);
  let failed = 0;
  for (const { id } of rows) {
    try {
      await finishProjectDelete(db, env, id);
    } catch (error) {
      failed += 1;
      log.error("project.delete.failed", {
        projectId: id,
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }
  return { finished: rows.length - failed, failed };
}

/** Only for projects already marked as deleted. The scheduled job retries a failure. */
export async function clearProjects(db: Db, env: Env, ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await finishProjectDelete(db, env, id);
    } catch (error) {
      log.error("project.delete.failed", {
        projectId: id,
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }
}
