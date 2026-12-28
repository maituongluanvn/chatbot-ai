import { DurableObject } from "cloudflare:workers";
import { MAX_MEMORIES, MAX_MEMORY_LENGTH, type Memory } from "@chatbot-ai/shared/schemas";
import { BYTES_PER_TOKEN } from "./context";
import type { Env } from "./types";

const tokensOf = (text: string) =>
  Math.ceil(new TextEncoder().encode(text).length / BYTES_PER_TOKEN);

/**
 * One per project, named by its ID. It alone holds the project's instructions and memories
 * (rule 1: D1 has only metadata). The Worker checks the owner in D1 before it calls this.
 */
export class ProjectStore extends DurableObject<Env> {
  /** deleteAll() also drops the tables, so every call makes sure that they are there. */
  private get sql() {
    const { sql } = this.ctx.storage;
    sql.exec("CREATE TABLE IF NOT EXISTS project (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    sql.exec(
      `CREATE TABLE IF NOT EXISTS memories (
         id TEXT PRIMARY KEY NOT NULL,
         text TEXT NOT NULL,
         source_conversation_id TEXT,
         created_at INTEGER NOT NULL
       )`,
    );
    return sql;
  }

  private read(key: string): string | null {
    const [row] = this.sql
      .exec<{ value: string }>("SELECT value FROM project WHERE key = ?", key)
      .toArray();
    return row?.value ?? null;
  }

  getInstructions(): string {
    return this.read("instructions") ?? "";
  }

  /** False once the project is deleted: its store takes nothing after that. */
  setInstructions(text: string): boolean {
    if (this.isCleared()) return false;
    this.sql.exec(
      "INSERT INTO project (key, value) VALUES ('instructions', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      text,
    );
    return true;
  }

  /** Newest first. */
  listMemories(): Memory[] {
    return this.sql
      .exec<{
        id: string;
        text: string;
        source_conversation_id: string | null;
        created_at: number;
      }>(
        "SELECT id, text, source_conversation_id, created_at FROM memories ORDER BY created_at DESC, id DESC",
      )
      .toArray()
      .map((row) => ({
        id: row.id,
        text: row.text,
        sourceConversationId: row.source_conversation_id,
        createdAt: row.created_at,
      }));
  }

  /**
   * Newest first, as many as fit the budget. The whole point is that a long project cannot
   * push the conversation out of the model's context.
   */
  memoriesForPrompt(budget: number): string[] {
    const chosen: string[] = [];
    let used = 0;
    for (const { text } of this.listMemories()) {
      const size = tokensOf(text);
      if (used + size > budget) break;
      chosen.push(text);
      used += size;
    }
    return chosen;
  }

  /** False once the project is deleted, as with the instructions. The oldest goes when full. */
  addMemories(items: Memory[]): boolean {
    if (this.isCleared()) return false;
    for (const { id, text, sourceConversationId, createdAt } of items) {
      this.sql.exec(
        "INSERT INTO memories (id, text, source_conversation_id, created_at) VALUES (?, ?, ?, ?)",
        id,
        text.slice(0, MAX_MEMORY_LENGTH),
        sourceConversationId,
        createdAt,
      );
    }
    // The oldest go first, so that a project that keeps talking stays within its limit.
    this.sql.exec(
      `DELETE FROM memories WHERE id NOT IN (
         SELECT id FROM memories ORDER BY created_at DESC, id DESC LIMIT ?
       )`,
      MAX_MEMORIES,
    );
    return true;
  }

  updateMemory(id: string, text: string): "saved" | "missing" | "cleared" {
    if (this.isCleared()) return "cleared";
    const { rowsWritten } = this.sql.exec(
      "UPDATE memories SET text = ? WHERE id = ?",
      text.slice(0, MAX_MEMORY_LENGTH),
      id,
    );
    return rowsWritten > 0 ? "saved" : "missing";
  }

  /** True when there was one to remove. */
  deleteMemory(id: string): boolean {
    return this.sql.exec("DELETE FROM memories WHERE id = ?", id).rowsWritten > 0;
  }

  /** Everything it holds, for the user's own copy of their data. */
  exportData(): { instructions: string; memories: Memory[] } {
    return { instructions: this.getInstructions(), memories: this.listMemories() };
  }

  /**
   * Deletes everything the user wrote, and keeps only a mark that refuses later writes, which
   * may still be on their way. Safe to repeat. A project ID is never used again.
   */
  async clear(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.sql.exec("INSERT OR REPLACE INTO project (key, value) VALUES ('cleared', '1')");
  }

  isCleared(): boolean {
    return this.read("cleared") !== null;
  }

  /** For tests: whether any text of the user is left. */
  hasData(): boolean {
    const [row] = this.sql
      .exec<{ count: number }>("SELECT COUNT(*) AS count FROM memories")
      .toArray();
    return this.read("instructions") !== null || (row?.count ?? 0) > 0;
  }
}
