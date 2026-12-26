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

export const CreatedConversationSchema = z.object({ id: z.uuid() });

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
