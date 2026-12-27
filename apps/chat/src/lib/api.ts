import {
  type Conversation,
  type ConversationPage,
  ConversationPageSchema,
  ConversationSchema,
  type ModelOption,
  ModelOptionsSchema,
  type UpdateConversation,
} from "@chatbot-ai/shared";
import { goToSignIn } from "./auth";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api${path}`, {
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

export async function fetchConversations(cursor: string | null, q = ""): Promise<ConversationPage> {
  const params = new URLSearchParams({ ...(cursor && { cursor }), ...(q && { q }) });
  const query = params.size > 0 ? `?${params}` : "";
  return ConversationPageSchema.parse(await read(await call(`/conversations${query}`)));
}

export async function fetchConversation(id: string): Promise<Conversation> {
  return ConversationSchema.parse(await read(await call(`/conversations/${id}`)));
}

export async function fetchModels(): Promise<ModelOption[]> {
  return ModelOptionsSchema.parse(await read(await call("/models"))).models;
}

export async function postConversation(): Promise<Conversation> {
  return ConversationSchema.parse(
    await read(await call("/conversations", { method: "POST", body: "{}" })),
  );
}

export async function patchConversation(
  id: string,
  change: UpdateConversation,
): Promise<Conversation> {
  const init = { method: "PATCH", body: JSON.stringify(change) };
  return ConversationSchema.parse(await read(await call(`/conversations/${id}`, init)));
}

export async function deleteConversation(id: string): Promise<void> {
  const response = await call(`/conversations/${id}`, { method: "DELETE" });
  // Another tab may have deleted it already.
  if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
}
