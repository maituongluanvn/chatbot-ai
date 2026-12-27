import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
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
    /** A models.id. Null follows the default model. Rows from before M2 say "default" instead. */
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

/** Files that users attach. The bytes are in R2. */
export const files = sqliteTable(
  "files",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    // No foreign key: a cascade would leave the objects in R2.
    conversationId: text("conversation_id").notNull(),
    r2Key: text("r2_key").notNull().unique(),
    name: text("name").notNull(),
    /** Found in the content, never taken from the browser. */
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    status: text("status", { enum: ["pending", "ready", "sent", "expired"] }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("idx_files_conversation").on(table.conversationId),
    index("idx_files_unsent").on(table.createdAt).where(sql`${table.status} <> 'sent'`),
  ],
);

/** The models an admin can offer. Prices are USD for a million tokens. */
export const models = sqliteTable("models", {
  id: text("id").primaryKey(),
  providerModelId: text("provider_model_id").notNull().unique(),
  label: text("label").notNull(),
  description: text("description").notNull().default(""),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  supportsTools: integer("supports_tools", { mode: "boolean" }).notNull().default(false),
  supportsImages: integer("supports_images", { mode: "boolean" }).notNull().default(false),
  contextTokens: integer("context_tokens").notNull(),
  maxOutputTokens: integer("max_output_tokens").notNull(),
  /** Null sends nothing, so the model uses its own default. */
  reasoningEffort: text("reasoning_effort", { enum: ["none", "low", "medium", "high"] }),
  inputPrice: real("input_price").notNull(),
  outputPrice: real("output_price").notNull(),
  fallbackModelId: text("fallback_model_id").references((): AnySQLiteColumn => models.id),
  health: text("health", { enum: ["untested", "ok", "failed"] })
    .notNull()
    .default("untested"),
  lastTestedAt: integer("last_tested_at", { mode: "timestamp_ms" }),
  lastLatencyMs: integer("last_latency_ms"),
  lastError: text("last_error"),
});

export const settings = sqliteTable("settings", {
  key: text("key", {
    enum: [
      "default_model_id",
      "title_model_id",
      "system_prompt",
      "max_file_mb",
      "max_files_per_message",
    ],
  }).primaryKey(),
  value: text("value").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** One row for each admin change, written in the same batch as the change. */
export const adminAudit = sqliteTable("admin_audit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** The admin's user ID. */
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  target: text("target").notNull(),
  before: text("before", { mode: "json" }),
  after: text("after", { mode: "json" }),
  at: integer("at", { mode: "timestamp_ms" }).notNull(),
});

export const schema = { ...authSchema, conversations, files, models, settings, adminAudit };
