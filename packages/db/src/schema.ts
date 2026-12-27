import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import * as authSchema from "./auth-schema";

export * from "./auth-schema";

/** Metadata only. Message text lives in the conversation's Durable Object. */
export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    // No foreign key: a cascade would skip clearing the conversation's Durable Object.
    userId: text("user_id").notNull(),
    title: text("title"),
    /** Null follows the default model. Rows from before M2 say "default" instead. */
    modelId: text("model_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    /** Set while a delete is unfinished. The row goes once the agent's storage is clear. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("idx_conversations_user_updated").on(table.userId, table.updatedAt),
    index("idx_conversations_deleted")
      .on(table.deletedAt)
      .where(sql`${table.deletedAt} IS NOT NULL`),
  ],
);

export const schema = { ...authSchema, conversations };
