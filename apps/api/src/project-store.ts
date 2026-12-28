import { DurableObject } from "cloudflare:workers";
import type { Env } from "./types";

/**
 * One per project, named by its ID. It alone holds the project's instructions (rule 1: D1 has
 * only metadata). The Worker checks the owner in D1 before it calls this.
 */
export class ProjectStore extends DurableObject<Env> {
  /** deleteAll() also drops the table, so every call makes sure that it is there. */
  private get sql() {
    const { sql } = this.ctx.storage;
    sql.exec("CREATE TABLE IF NOT EXISTS project (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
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

  /** Everything it holds, for the user's own copy of their data. */
  exportData(): { instructions: string } {
    return { instructions: this.getInstructions() };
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
    return this.read("instructions") !== null;
  }
}
