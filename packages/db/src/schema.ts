import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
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
    /** A topic name from the shared list, chosen with the automatic title. */
    icon: text("icon"),
    /** A models.id. Null follows the default model. Rows from before M2 say "default" instead. */
    modelId: text("model_id"),
    /** An agents.id of the same user. Null for a chat without one. */
    agentId: text("agent_id"),
    /** A projects.id of the same user. Null for a chat outside any project. */
    projectId: text("project_id"),
    /** A knowledge_bases.id of the same user. Null for a chat that asks no documents. */
    knowledgeBaseId: text("knowledge_base_id"),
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
    index("idx_conversations_project")
      .on(table.projectId)
      .where(sql`${table.projectId} IS NOT NULL`),
  ],
);

/** Metadata only. A project's instructions and memory live in its ProjectStore Durable Object. */
export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    usesMemory: integer("uses_memory", { mode: "boolean" }).notNull().default(true),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    /** Set while a delete is unfinished. The row goes once its Durable Object is clear. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("idx_projects_user").on(table.userId, table.updatedAt),
    index("idx_projects_deleted").on(table.deletedAt).where(sql`${table.deletedAt} IS NOT NULL`),
  ],
);

/**
 * Assistants that users make. The instructions are the user's settings, not message text.
 * Deleting one removes its row; its chats go on without it.
 */
export const agents = sqliteTable(
  "agents",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    /** A topic name from the shared list. */
    icon: text("icon"),
    description: text("description").notNull().default(""),
    instructions: text("instructions").notNull().default(""),
    /** A JSON array of strings. */
    starters: text("starters", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** A models.id. Null follows the default model. */
    modelId: text("model_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("idx_agents_user").on(table.userId, table.updatedAt)],
);

/**
 * A knowledge base: a named set of documents that a chat can answer from. Only metadata here; the
 * documents' text and passages live in R2 and the index (rule 1).
 */
export const knowledgeBases = sqliteTable(
  "knowledge_bases",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    /** Set while a delete is unfinished. The row goes once its files and vectors are gone. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("idx_knowledge_bases_user").on(table.userId, table.updatedAt),
    index("idx_knowledge_bases_deleted")
      .on(table.deletedAt)
      .where(sql`${table.deletedAt} IS NOT NULL`),
  ],
);

/** One document of a knowledge base. Its bytes are in R2, its passages in R2 and the index. */
export const documents = sqliteTable(
  "documents",
  {
    id: text("id").primaryKey(),
    knowledgeBaseId: text("knowledge_base_id").notNull(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    /** Found in the content, never taken from the browser. */
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    r2Key: text("r2_key").notNull().unique(),
    /** waiting, indexing, ready or failed. */
    status: text("status", { enum: ["waiting", "indexing", "ready", "failed"] }).notNull(),
    /** What went wrong for the user. Never the document's text. */
    error: text("error"),
    /** How many passages the index holds for it. */
    chunks: integer("chunks").notNull().default(0),
    sourceUrl: text("source_url"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    /** Set while a delete is unfinished. The row goes once its objects and vectors are gone. */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("idx_documents_base").on(table.knowledgeBaseId),
    index("idx_documents_user").on(table.userId),
    index("idx_documents_deleted").on(table.deletedAt).where(sql`${table.deletedAt} IS NOT NULL`),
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
  /** Failed daily checks in a row. */
  failures: integer("failures").notNull().default(0),
});

export const settings = sqliteTable("settings", {
  key: text("key", {
    enum: [
      "default_model_id",
      "title_model_id",
      "system_prompt",
      "max_file_mb",
      "max_files_per_message",
      "user_daily_messages",
      "user_daily_tokens",
      "site_daily_cost_usd",
      "allows_sign_ups",
      "knowledge_bases_per_user",
      "documents_per_base",
      "max_document_mb",
      "guest_messages",
    ],
  }).primaryKey(),
  value: text("value").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/** The AI Gateway connection that the admin site saves. Always one row. See connection.ts. */
export const aiConnection = sqliteTable("ai_connection", {
  id: integer("id").primaryKey(),
  /** "environment" follows the values of the deployment. */
  mode: text("mode", { enum: ["environment", "binding", "token"] })
    .notNull()
    .default("environment"),
  accountId: text("account_id"),
  gatewayId: text("gateway_id"),
  tokenEncrypted: text("token_encrypted"),
  tokenLast4: text("token_last4"),
  /** Grows with every change. A model test counts only for the version it ran with. */
  version: integer("version").notNull().default(1),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * People who can sign in to the admin site, next to the built-in "admin", which has no row. They
 * are not users of the chat app.
 */
export const adminAccounts = sqliteTable("admin_accounts", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  role: text("role", { enum: ["owner", "admin", "support", "viewer"] }).notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/** One row for each admin change, written in the same batch as the change. */
export const adminAudit = sqliteTable("admin_audit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** The username on the admin site, or "system". */
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  target: text("target").notNull(),
  before: text("before", { mode: "json" }),
  after: text("after", { mode: "json" }),
  at: integer("at", { mode: "timestamp_ms" }).notNull(),
});

/** One row for each answer and title. The key is the conversation and the request in it. */
export const usageEvents = sqliteTable(
  "usage_events",
  {
    requestId: text("request_id").primaryKey(),
    kind: text("kind", { enum: ["chat", "title"] }).notNull(),
    userId: text("user_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    modelId: text("model_id").notNull(),
    /** In UTC, such as 2026-12-27. */
    day: text("day").notNull(),
    /** While reserved, the tokens and cost are the most that the answer may use. */
    status: text("status", {
      enum: ["reserved", "completed", "aborted", "error", "expired"],
    }).notNull(),
    isFallback: integer("is_fallback", { mode: "boolean" }).notNull().default(false),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    /** Millionths of a dollar. */
    costMicros: integer("cost_micros").notNull(),
    latencyMs: integer("latency_ms"),
    error: text("error"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("idx_usage_events_open")
      .on(table.day, table.userId)
      .where(sql`${table.status} = 'reserved'`),
    index("idx_usage_events_created").on(table.createdAt),
  ],
);

/** The finished events, added up. */
export const usageDaily = sqliteTable(
  "usage_daily",
  {
    day: text("day").notNull(),
    userId: text("user_id").notNull(),
    modelId: text("model_id").notNull(),
    messages: integer("messages").notNull(),
    failures: integer("failures").notNull(),
    tokens: integer("tokens").notNull(),
    costMicros: integer("cost_micros").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.userId, table.modelId] })],
);

/** Limits of single users. Null follows the setting. */
export const userQuotas = sqliteTable("user_quotas", {
  userId: text("user_id").primaryKey(),
  dailyMessages: integer("daily_messages"),
  dailyTokens: integer("daily_tokens"),
});

export const schema = {
  ...authSchema,
  conversations,
  agents,
  projects,
  knowledgeBases,
  documents,
  files,
  models,
  settings,
  aiConnection,
  adminAccounts,
  adminAudit,
  usageEvents,
  usageDaily,
  userQuotas,
};
