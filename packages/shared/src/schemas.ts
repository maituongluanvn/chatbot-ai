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

export const RenameConversationSchema = z
  .object({ title: z.string().trim().min(1).max(MAX_TITLE_LENGTH) })
  .strict();

export const ConversationSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type Conversation = z.infer<typeof ConversationSchema>;

export const ConversationListQuerySchema = z.object({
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

export const MAX_MESSAGE_LENGTH = 32_000;

/** The body of a chat request: one new text message, never the history. */
export const ChatRequestBodySchema = z.object({
  trigger: z.literal("submit-message"),
  messages: z.tuple([
    z.object({
      id: z.string().min(1).max(64),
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
});

/** Saved with each assistant message. */
export const MessageMetadataSchema = z.object({
  modelId: z.string().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
});

export type MessageMetadata = z.infer<typeof MessageMetadataSchema>;

export type ChatMessage = UIMessage<MessageMetadata>;
