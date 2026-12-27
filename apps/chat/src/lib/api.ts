import {
  type Conversation,
  type ConversationPage,
  ConversationPageSchema,
  ConversationSchema,
} from "@chatbot-ai/shared";
import { goToSignIn } from "./auth";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api/conversations${path}`, {
    ...init,
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (response.status === 401) goToSignIn();
  return response;
}

async function read(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function fetchConversations(cursor: string | null): Promise<ConversationPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return ConversationPageSchema.parse(await read(await call(query)));
}

export async function postConversation(): Promise<Conversation> {
  return ConversationSchema.parse(await read(await call("", { method: "POST", body: "{}" })));
}

export async function patchConversation(id: string, title: string): Promise<Conversation> {
  const init = { method: "PATCH", body: JSON.stringify({ title }) };
  return ConversationSchema.parse(await read(await call(`/${id}`, init)));
}

export async function deleteConversation(id: string): Promise<void> {
  const response = await call(`/${id}`, { method: "DELETE" });
  // Another tab may have deleted it already.
  if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
}
