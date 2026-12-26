import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Conversations table
export const conversations = sqliteTable("conversations", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  modelId: text("model_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Not used since M1: messages live in each conversation's Durable Object. Kept until no
// deployed code writes to it, then drop it in a migration.
export const messages = sqliteTable(
  "messages",
  {
    id: text("id").notNull(),
    conversationId: text("conversation_id").notNull(),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    metadata: text("metadata"), // JSON: tokens used, finish reason, etc
  },
  (table) => [primaryKey({ columns: [table.id, table.conversationId] })],
);

export const schema = {
  conversations,
  messages,
};
