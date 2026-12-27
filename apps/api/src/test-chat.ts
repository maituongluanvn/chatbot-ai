import { runInDurableObject } from "cloudflare:test";
import { exports, env as workerEnv } from "cloudflare:workers";
import type { ChatMessage } from "@chatbot-ai/shared/schemas";
import type { ChatAgent } from "./chat-agent";
import { createDevSession } from "./dev-session";
import type { Env } from "./types";

export const env = workerEnv as unknown as Env;

export const ORIGIN = "http://localhost:5173";

/** What the browser sends for a signed-in user. Creates the user on first use. */
export async function signIn(userId: string): Promise<Record<string, string>> {
  const session = await createDevSession({ userId, token: `token-${userId}` });
  await env.DB.batch(session.statements.map((sql) => env.DB.prepare(sql)));
  return { Cookie: session.cookie, Origin: ORIGIN };
}

export const fetchWorker = (path: string, init?: RequestInit) =>
  (exports as unknown as { default: Fetcher }).default.fetch(`${ORIGIN}${path}`, init);

export const request = async (path: string, userId: string, init: RequestInit = {}) =>
  fetchWorker(path, { ...init, headers: { ...(await signIn(userId)), ...init.headers } });

export async function createConversation(userId = "alice"): Promise<string> {
  const response = await request("/api/conversations", userId, { method: "POST", body: "{}" });
  return (await response.json<{ id: string }>()).id;
}

export async function savedMessages(id: string, userId = "alice"): Promise<ChatMessage[]> {
  return (await request(`/agents/chat-agent/${id}/get-messages`, userId)).json();
}

export const textOf = (message: ChatMessage): string =>
  message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");

export const withAgent = <T>(id: string, run: (agent: ChatAgent) => T | Promise<T>) =>
  runInDurableObject(env.ChatAgent.get(env.ChatAgent.idFromName(id)), run);

interface Frame {
  type: string;
  id?: string;
  body?: string;
  done?: boolean;
  error?: boolean;
  replay?: boolean;
  messages?: ChatMessage[];
}

/** One browser tab: a real WebSocket to the Worker that records every frame. */
export async function openTab(id: string, userId = "alice") {
  const response = await request(`/agents/chat-agent/${id}`, userId, {
    headers: { Upgrade: "websocket" },
  });
  const socket = response.webSocket;
  if (!socket) throw new Error(`No WebSocket: ${response.status}`);
  const frames: Frame[] = [];
  socket.addEventListener("message", (event) => {
    frames.push(JSON.parse(event.data as string));
  });
  socket.accept();

  const sendFrame = (frame: unknown) => socket.send(JSON.stringify(frame));

  const waitFor = async (matches: (frame: Frame) => boolean): Promise<Frame> => {
    for (let waited = 0; waited < 4000; waited += 5) {
      const frame = frames.find(matches);
      if (frame) return frame;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Timed out. Frames: ${frames.map((frame) => frame.type).join(", ")}`);
  };

  return {
    frames,
    sendFrame,
    waitFor,
    close: () => socket.close(1000),
    send: (requestId: string, text: string, body: Record<string, unknown> = {}) =>
      sendFrame({
        type: "cf_agent_use_chat_request",
        id: requestId,
        init: {
          method: "POST",
          body: JSON.stringify({
            trigger: "submit-message",
            messages: [
              { id: `message-${requestId}`, role: "user", parts: [{ type: "text", text }] },
            ],
            ...body,
          }),
        },
      }),
    regenerate: (requestId: string, messageId: string) =>
      sendFrame({
        type: "cf_agent_use_chat_request",
        id: requestId,
        init: {
          method: "POST",
          body: JSON.stringify({ trigger: "regenerate-message", messageId }),
        },
      }),
    waitForEnd: (requestId: string) =>
      waitFor((frame) => frame.id === requestId && (frame.done === true || frame.error === true)),
    /** The answer as this tab would show it: every text delta it received, in order. */
    answer: (requestId: string) =>
      frames
        .filter((frame) => frame.id === requestId && frame.body?.startsWith("{"))
        .map((frame) => JSON.parse(frame.body as string))
        .map((chunk) => (chunk.type === "text-delta" ? chunk.delta : ""))
        .join(""),
  };
}
