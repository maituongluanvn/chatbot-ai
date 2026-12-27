import type { UIMessage } from "ai";
import { z } from "zod";

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  environment: z.string(),
  database: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const CreateConversationSchema = z.object({}).strict();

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

export const ConversationSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  /** Null follows the default model. */
  modelId: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type Conversation = z.infer<typeof ConversationSchema>;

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
});

export const ModelOptionsSchema = z.object({ models: z.array(ModelOptionSchema) });

export type ModelOption = z.infer<typeof ModelOptionSchema>;

export const MAX_MESSAGE_LENGTH = 32_000;

const MessageIdSchema = z.string().min(1).max(64);

/**
 * The body of a chat request, never the history. To send one new text message, or to answer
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
        parts: z.tuple([
          z.object({
            type: z.literal("text"),
            text: z
              .string()
              .max(MAX_MESSAGE_LENGTH)
              .refine((text) => text.trim().length > 0),
          }),
        ]),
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
export const TitleFrameSchema = z.object({ type: z.literal(TITLE_FRAME), title: z.string() });

/** Saved with each assistant message. */
export const MessageMetadataSchema = z.object({
  /** The provider's ID of the model that answered, after any fallback. */
  modelId: z.string().optional(),
  /** The label of the chosen model, when it was turned off and the default answered. */
  unavailableModel: z.string().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
});

export type MessageMetadata = z.infer<typeof MessageMetadataSchema>;

export type ChatMessage = UIMessage<MessageMetadata>;
