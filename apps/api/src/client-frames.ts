import { ChatRequestBodySchema } from "@chatbot-ai/shared/schemas";
import { MessageType } from "@cloudflare/ai-chat/types";
import { z } from "zod";

const RequestIdSchema = z.string().min(1).max(64);

const ChatRequestFrameSchema = z.object({
  type: z.literal(MessageType.CF_AGENT_USE_CHAT_REQUEST),
  id: RequestIdSchema,
  init: z.object({ body: z.string() }),
});

const ControlFrameSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(MessageType.CF_AGENT_CHAT_REQUEST_CANCEL),
    id: RequestIdSchema,
  }),
  z.object({
    type: z.literal(MessageType.CF_AGENT_STREAM_RESUME_ACK),
    id: RequestIdSchema,
  }),
  z.object({
    type: z.literal(MessageType.CF_AGENT_STREAM_RESUME_REQUEST),
    probeId: RequestIdSchema.optional(),
    requestIds: z.array(RequestIdSchema).max(8).optional(),
  }),
]);

export type ClientFrame =
  | { kind: "accepted"; text: string; request?: { id: string; messageId: string } }
  | { kind: "rejected"; requestId: string }
  | { kind: "ignored" };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The agent protocol also lets a client replace the transcript, clear it, set the
 * agent's state and answer tool calls. This app uses none of that, so only sending one
 * message, stopping and resuming get through, rebuilt from their validated fields.
 */
export function readClientFrame(message: unknown): ClientFrame {
  const frame = typeof message === "string" ? parseJson(message) : undefined;

  const control = ControlFrameSchema.safeParse(frame);
  if (control.success) return { kind: "accepted", text: JSON.stringify(control.data) };

  const request = ChatRequestFrameSchema.safeParse(frame);
  if (!request.success) return { kind: "ignored" };

  const { type, id, init } = request.data;
  const body = ChatRequestBodySchema.safeParse(parseJson(init.body));
  if (!body.success) return { kind: "rejected", requestId: id };

  return {
    kind: "accepted",
    request: { id, messageId: body.data.messages[0].id },
    text: JSON.stringify({
      type,
      id,
      init: { method: "POST", body: JSON.stringify(body.data) },
    }),
  };
}
