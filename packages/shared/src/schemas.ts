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

export const MAX_MESSAGE_LENGTH = 32_000;

export const ChatRequestSchema = z
  .object({
    conversationId: z.uuid(),
    text: z
      .string()
      .max(MAX_MESSAGE_LENGTH)
      .refine((text) => text.trim().length > 0),
  })
  .strict();

export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const MessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  createdAt: z.number().optional(),
});

export type Message = z.infer<typeof MessageSchema>;

export const ConversationSchema = z.object({
  id: z.string(),
  messages: z.array(MessageSchema),
});

export type Conversation = z.infer<typeof ConversationSchema>;
