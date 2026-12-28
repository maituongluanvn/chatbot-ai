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

/** The agent must be the user's own. The server checks that. */
export const CreateConversationSchema = z.object({ agentId: z.uuid().optional() }).strict();

export type CreateConversation = z.infer<typeof CreateConversationSchema>;

export const MAX_TITLE_LENGTH = 100;

/** Null as the model follows the default. The server checks that the model is enabled. */
export const UpdateConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    modelId: z.string().min(1).max(100).nullable().optional(),
  })
  .strict()
  .refine((body) => body.title !== undefined || body.modelId !== undefined);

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

export const ConversationListQuerySchema = z.object({
  /** Part of a title. */
  q: z.string().trim().max(MAX_TITLE_LENGTH).optional(),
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

/** What the sign-in page needs before anyone is signed in. */
export const SignInOptionsSchema = z.object({
  allowsSignUps: z.boolean(),
  /** Null when Turnstile is not set up, as on a local machine. */
  turnstileSiteKey: z.string().nullable(),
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

/** Saved with each assistant message. */
export const MessageMetadataSchema = z.object({
  /** The provider's ID of the model that answered, after any fallback. */
  modelId: z.string().optional(),
  /** The label of the chosen model, when it was turned off and the default answered. */
  unavailableModel: z.string().optional(),
  /** The names of files of which the model got only the first part. */
  cutFiles: z.array(z.string()).optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
});

export type MessageMetadata = z.infer<typeof MessageMetadataSchema>;

export type ChatMessage = UIMessage<MessageMetadata, { file: FileInfo }>;
