import type { UIMessage } from "ai";
import { z } from "zod";

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  environment: z.string(),
  database: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ErrorSchema = z.object({ error: z.string() });

/** The server's refusal when a guest has sent all they may. The chat app asks them to sign in. */
export const GUEST_LIMIT = "You have used all the messages of a guest. Sign in to go on.";

/** The server's answer when a guest asks for what needs an account. */
export const NEEDS_ACCOUNT = "Sign in to use this.";

/** The agent and the project must be the user's own. The server checks that. */
export const CreateConversationSchema = z
  .object({ agentId: z.uuid().optional(), projectId: z.uuid().optional() })
  .strict();

export type CreateConversation = z.infer<typeof CreateConversationSchema>;

export const MAX_TITLE_LENGTH = 100;

/**
 * Null as the model follows the default, and null as the project moves the chat out. The server
 * checks that the model is enabled and that the project is the user's.
 */
export const UpdateConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    modelId: z.string().min(1).max(100).nullable().optional(),
    projectId: z.uuid().nullable().optional(),
    /** Null asks no documents. The server checks that the knowledge base is the user's. */
    knowledgeBaseId: z.uuid().nullable().optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined));

export type UpdateConversation = z.infer<typeof UpdateConversationSchema>;

/** What a chat can be about. The chat app has an icon for each. */
export const TOPICS = [
  "code",
  "writing",
  "language",
  "math",
  "science",
  "learning",
  "idea",
  "travel",
  "food",
  "health",
  "money",
  "chat",
] as const;
export type Topic = (typeof TOPICS)[number];
/** A topic from a newer or older version counts as none. */
const TopicSchema = z.enum(TOPICS).nullable().catch(null);

export const ConversationSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  /** Chosen with the automatic title. */
  icon: TopicSchema,
  /** Null follows the default model. */
  modelId: z.string().nullable(),
  /** The agent that answers here. It may since have been deleted. */
  agentId: z.string().nullable(),
  /** Null for a chat outside any project. */
  projectId: z.string().nullable(),
  /** The knowledge base this chat answers from, or null. It may since have been deleted. */
  knowledgeBaseId: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type Conversation = z.infer<typeof ConversationSchema>;

export const MAX_AGENTS = 50;
export const MAX_AGENT_NAME_LENGTH = 80;
export const MAX_AGENT_DESCRIPTION_LENGTH = 300;
export const MAX_AGENT_INSTRUCTIONS_LENGTH = 8_000;
export const MAX_STARTERS = 4;
export const MAX_STARTER_LENGTH = 200;

const AgentFields = {
  name: z.string().trim().min(1).max(MAX_AGENT_NAME_LENGTH),
  icon: z.enum(TOPICS).nullable(),
  description: z.string().trim().max(MAX_AGENT_DESCRIPTION_LENGTH),
  instructions: z.string().trim().max(MAX_AGENT_INSTRUCTIONS_LENGTH),
  starters: z.array(z.string().trim().min(1).max(MAX_STARTER_LENGTH)).max(MAX_STARTERS),
  /** Null follows the default model. The server checks that the model is enabled. */
  modelId: z.string().min(1).max(100).nullable(),
};

/** Fields that are left out get their empty value. */
export const CreateAgentSchema = z
  .object({
    name: AgentFields.name,
    icon: AgentFields.icon.default(null),
    description: AgentFields.description.default(""),
    instructions: AgentFields.instructions.default(""),
    starters: AgentFields.starters.default([]),
    modelId: AgentFields.modelId.default(null),
  })
  .strict();

export type CreateAgent = z.infer<typeof CreateAgentSchema>;

export const UpdateAgentSchema = z
  .object({
    name: AgentFields.name.optional(),
    icon: AgentFields.icon.optional(),
    description: AgentFields.description.optional(),
    instructions: AgentFields.instructions.optional(),
    starters: AgentFields.starters.optional(),
    modelId: AgentFields.modelId.optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined));

export type UpdateAgent = z.infer<typeof UpdateAgentSchema>;

export const AgentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: TopicSchema,
  description: z.string(),
  instructions: z.string(),
  starters: z.array(z.string()),
  /** Null follows the default model. */
  modelId: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type Agent = z.infer<typeof AgentSchema>;

export const AgentListSchema = z.object({ agents: z.array(AgentSchema) });

export const MAX_PROJECTS = 100;
export const MAX_PROJECT_NAME_LENGTH = 80;
export const MAX_PROJECT_INSTRUCTIONS_LENGTH = 8_000;

export const CreateProjectSchema = z
  .object({ name: z.string().trim().min(1).max(MAX_PROJECT_NAME_LENGTH) })
  .strict();

export type CreateProject = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_PROJECT_NAME_LENGTH).optional(),
    archived: z.boolean().optional(),
    /** Every chat of the project gets these, with every model. */
    instructions: z.string().trim().max(MAX_PROJECT_INSTRUCTIONS_LENGTH).optional(),
    /** Off saves nothing after an answer, and sends nothing to the model. */
    usesMemory: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined));

export type UpdateProject = z.infer<typeof UpdateProjectSchema>;

/** What happens to the chats of a deleted project. By default they move out of it. */
export const DeleteProjectQuerySchema = z.object({
  chats: z.enum(["move-out", "delete"]).default("move-out"),
});

export const ProjectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  usesMemory: z.boolean(),
  /** Null while the project is active. */
  archivedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type Project = z.infer<typeof ProjectSchema>;

/** One project with the text of its instructions, which only its own route returns. */
export const ProjectDetailSchema = ProjectSchema.extend({ instructions: z.string() });

export type ProjectDetail = z.infer<typeof ProjectDetailSchema>;

export const ProjectListSchema = z.object({ projects: z.array(ProjectSchema) });

/** At most this many memories for one project. The oldest goes first when it is full. */
export const MAX_MEMORIES = 200;
export const MAX_MEMORY_LENGTH = 500;

/** A fact that a project remembers. Its text lives in the project's own store, never in D1. */
export const MemorySchema = z.object({
  id: z.uuid(),
  text: z.string(),
  /** The chat that it was saved from, when one said it. */
  sourceConversationId: z.string().nullable(),
  createdAt: z.number(),
});

export type Memory = z.infer<typeof MemorySchema>;

export const MemoryListSchema = z.object({ memories: z.array(MemorySchema) });

export const UpdateMemorySchema = z
  .object({ text: z.string().trim().min(1).max(MAX_MEMORY_LENGTH) })
  .strict();

export type UpdateMemory = z.infer<typeof UpdateMemorySchema>;

/** Finished answers and titles. Cost is an estimate from the prices of the models. */
const UsageSumsSchema = z.object({
  messages: z.number(),
  tokens: z.number(),
  costUsd: z.number(),
});

/** Always the signed-in user's own usage. Days and months are in UTC. */
export const UserUsageSchema = z.object({
  today: UsageSumsSchema.extend({ day: z.string() }),
  month: UsageSumsSchema.extend({ month: z.string() }),
  /** What the user may use in one day. */
  limits: z.object({ dailyMessages: z.number(), dailyTokens: z.number() }),
  /** Every day of the last 30, oldest first. */
  days: z.array(UsageSumsSchema.extend({ day: z.string() })),
  /** Every month of the last 12, oldest first, such as 2026-12. */
  months: z.array(UsageSumsSchema.extend({ month: z.string() })),
  /** This month, the most expensive first. */
  models: z.array(UsageSumsSchema.extend({ id: z.string(), label: z.string() })),
});

export type UserUsage = z.infer<typeof UserUsageSchema>;

export const ConversationListQuerySchema = z.object({
  /** Part of a title. */
  q: z.string().trim().max(MAX_TITLE_LENGTH).optional(),
  /** Only the chats of this project of the user's. */
  projectId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  /** Opaque to clients: the last row's update time and ID. */
  cursor: z
    .string()
    .regex(/^\d{1,15}_[0-9a-f-]{36}$/)
    .transform((value) => {
      const [updatedAt, id] = value.split("_");
      return { updatedAt: Number(updatedAt), id };
    })
    .optional(),
});

export const ConversationPageSchema = z.object({
  conversations: z.array(ConversationSchema),
  nextCursor: z.string().nullable(),
});

export type ConversationPage = z.infer<typeof ConversationPageSchema>;

/** What the model picker shows. Only enabled models are listed. */
export const ModelOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  isDefault: z.boolean(),
  supportsImages: z.boolean(),
});

export const FileLimitsSchema = z.object({ maxFileMb: z.number(), maxFilesPerMessage: z.number() });

export type FileLimits = z.infer<typeof FileLimitsSchema>;

export const ModelOptionsSchema = z.object({
  models: z.array(ModelOptionSchema),
  files: FileLimitsSchema,
});

export type ModelOption = z.infer<typeof ModelOptionSchema>;

export const MAX_MESSAGE_LENGTH = 32_000;

/** The most files in a message that an admin can allow. */
export const MAX_FILES = 10;
export const MAX_FILE_NAME_LENGTH = 200;

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const FILE_TYPES = [
  ...IMAGE_TYPES,
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
] as const;

export type FileType = (typeof FILE_TYPES)[number];

export const isImage = (mime: string): boolean => (IMAGE_TYPES as readonly string[]).includes(mime);

/** What a message holds of a file: never its content (rule 7). */
export const FileInfoSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mime: z.enum(FILE_TYPES),
  size: z.number(),
});

export type FileInfo = z.infer<typeof FileInfoSchema>;

/** What a knowledge base takes: the chat files' text types, plus Word and Excel. */
export const DOCUMENT_TYPES = [
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Limits that hold until an admin changes them. */
export const KnowledgeLimitsSchema = z.object({
  knowledgeBases: z.number(),
  documentsPerBase: z.number(),
  maxDocumentMb: z.number(),
});

export type KnowledgeLimits = z.infer<typeof KnowledgeLimitsSchema>;

export const MAX_KNOWLEDGE_BASE_NAME = 80;

export const DocumentStatusSchema = z.enum(["waiting", "indexing", "ready", "failed"]);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

/** One document of a knowledge base. Never its text (rule 7). */
export const DocumentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mime: z.enum(DOCUMENT_TYPES),
  size: z.number(),
  status: DocumentStatusSchema,
  /** What went wrong for the user, in the app's words. Null unless failed. */
  error: z.string().nullable(),
  chunks: z.number(),
  createdAt: z.number(),
});

export type KnowledgeDocument = z.infer<typeof DocumentSchema>;

export const KnowledgeBaseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  documentCount: z.number(),
});

export type KnowledgeBase = z.infer<typeof KnowledgeBaseSchema>;

export const KnowledgeBaseDetailSchema = KnowledgeBaseSchema.extend({
  documents: z.array(DocumentSchema),
});

export type KnowledgeBaseDetail = z.infer<typeof KnowledgeBaseDetailSchema>;

export const KnowledgeBaseListSchema = z.object({
  knowledgeBases: z.array(KnowledgeBaseSchema),
  limits: KnowledgeLimitsSchema,
});

export type KnowledgeBaseList = z.infer<typeof KnowledgeBaseListSchema>;

export const CreateKnowledgeBaseSchema = z
  .object({ name: z.string().trim().min(1).max(MAX_KNOWLEDGE_BASE_NAME) })
  .strict();

export type CreateKnowledgeBase = z.infer<typeof CreateKnowledgeBaseSchema>;

export const RenameKnowledgeBaseSchema = CreateKnowledgeBaseSchema;
export type RenameKnowledgeBase = z.infer<typeof RenameKnowledgeBaseSchema>;

export const UploadDocumentQuerySchema = z
  .object({ name: z.string().min(1).max(MAX_FILE_NAME_LENGTH) })
  .strict();

/** One passage, for the owner of its document. */
export const PassageSchema = z.object({
  documentId: z.uuid(),
  name: z.string(),
  position: z.number().int().min(0),
  text: z.string(),
});

export type Passage = z.infer<typeof PassageSchema>;

/** What the sign-in page needs before anyone is signed in. */
export const SignInOptionsSchema = z.object({
  allowsSignUps: z.boolean(),
  /** Null when Turnstile is not set up, as on a local machine. */
  turnstileSiteKey: z.string().nullable(),
  /** What a guest may send in total without signing in. 0 when guests cannot start. */
  guestMessages: z.number(),
  /** False while sign-in is hidden: the app links nowhere to it, and visitors are guests. */
  showsSignIn: z.boolean(),
});

export type SignInOptions = z.infer<typeof SignInOptionsSchema>;

/** The user types their address, so that nobody deletes an account by accident. */
export const DeleteAccountSchema = z.object({ email: z.string().max(320) }).strict();

export const UploadQuerySchema = z.object({ name: z.string().trim().min(1) });

const MessageIdSchema = z.string().min(1).max(64);

/**
 * The body of a chat request, never the history. To send one new message, or to answer
 * again. "replaces" and "messageId" name a saved message. The server removes the messages
 * after that point, so the browser never says what the transcript is.
 */
export const ChatRequestBodySchema = z.discriminatedUnion("trigger", [
  z.object({
    trigger: z.literal("submit-message"),
    messages: z.tuple([
      z.object({
        id: MessageIdSchema,
        role: z.literal("user"),
        parts: z
          .array(
            z.discriminatedUnion("type", [
              z.object({
                type: z.literal("text"),
                text: z
                  .string()
                  .max(MAX_MESSAGE_LENGTH)
                  .refine((text) => text.trim().length > 0),
              }),
              // Only the ID counts. The server looks up the rest.
              z.object({ type: z.literal("data-file"), data: z.object({ id: z.uuid() }) }),
            ]),
          )
          .min(1)
          .max(MAX_FILES + 1)
          .refine((parts) => parts.filter(({ type }) => type === "text").length <= 1),
      }),
    ]),
    /** The user message that this one is an edit of. */
    replaces: MessageIdSchema.optional(),
  }),
  z.object({
    trigger: z.literal("regenerate-message"),
    /** The answer to replace, or the user message whose answer failed. */
    messageId: MessageIdSchema,
  }),
]);

export type ChatRequestBody = z.infer<typeof ChatRequestBodySchema>;

/** Sent to every open tab when the server has named the conversation. */
export const TITLE_FRAME = "chatbot_title";
export const TitleFrameSchema = z.object({
  type: z.literal(TITLE_FRAME),
  title: z.string(),
  icon: TopicSchema,
});

/** Sent to every open tab after the server has saved facts from an answer. Undo deletes them. */
export const MEMORY_FRAME = "chatbot_memory";
export const MemoryFrameSchema = z.object({
  type: z.literal(MEMORY_FRAME),
  projectId: z.uuid(),
  memories: z.array(MemorySchema.pick({ id: true, text: true })),
});

/** Saved with each assistant message. */
/** One passage of a knowledge base that a turn retrieved and numbered. */
export const SourceSchema = z.object({
  /** The number the model was given, and cites as [n]. */
  number: z.number().int().min(1),
  documentId: z.uuid(),
  name: z.string(),
  /** Which passage of the document, from zero. */
  position: z.number().int().min(0),
});

export type Source = z.infer<typeof SourceSchema>;

export const MessageMetadataSchema = z.object({
  /** The provider's ID of the model that answered, after any fallback. */
  modelId: z.string().optional(),
  /** The passages the answer was given, numbered as it cites them. Empty when none matched. */
  sources: z.array(SourceSchema).optional(),
  /** The knowledge base the sources came from, for loading one passage. */
  knowledgeBaseId: z.uuid().optional(),
  /** The label of the chosen model, when it was turned off and the default answered. */
  unavailableModel: z.string().optional(),
  /** The names of files of which the model got only the first part. */
  cutFiles: z.array(z.string()).optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
});

export type MessageMetadata = z.infer<typeof MessageMetadataSchema>;

export type ChatMessage = UIMessage<MessageMetadata, { file: FileInfo }>;
