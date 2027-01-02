import type { ModelOption, UserUsage } from "@chatbot-ai/shared";

/** Which allowance the chat's bar shows, and how much of it is gone. */
export type ChatLimit = {
  /** `model`: this chat's model has its own daily limit. `daily`: the day's messages for
   * every model together. `guest`: every message a guest ever sent. */
  kind: "model" | "daily" | "guest";
  /** The model's name, for the `model` kind only. */
  modelLabel: string | null;
  used: number;
  max: number;
  atLimit: boolean;
};

type Chat = {
  /** The model this chat was set to, or null while it follows the agent or the default. */
  modelId: string | null;
  /** The model of the chat's agent, if it has one. */
  agentModelId: string | null;
  /** The enabled models, to find the default when nothing else picked one. */
  models: ModelOption[];
  isGuest: boolean;
};

/**
 * The one allowance worth showing next to the composer. A guest has a single allowance for
 * every message they ever send, so their own is the only one that can stop them. For an
 * account, the model's own daily limit is the one that bites first; a model without one
 * leaves the day's total across all models.
 *
 * The server still decides every limit: this only chooses what to draw.
 */
export function chatLimit(usage: UserUsage, chat: Chat): ChatLimit {
  if (chat.isGuest) {
    return limit("guest", null, usage.guestMessagesUsed, usage.limits.guestMessages);
  }
  const id = chat.modelId ?? chat.agentModelId ?? defaultModelId(chat.models);
  const model = usage.modelsToday.find((candidate) => candidate.id === id);
  if (model && model.limit !== null) {
    return limit("model", model.label, model.messages, model.limit);
  }
  return limit("daily", null, usage.today.messages, usage.limits.dailyMessages);
}

/** The model the server falls back to, which is what a chat without a pick will use. */
const defaultModelId = (models: ModelOption[]) =>
  models.find(({ isDefault }) => isDefault)?.id ?? null;

/** When a daily limit starts again: the next midnight UTC, because the day is UTC. */
export function nextUtcMidnight(now: Date = new Date()) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
}

const limit = (
  kind: ChatLimit["kind"],
  modelLabel: string | null,
  used: number,
  max: number,
): ChatLimit => ({ kind, modelLabel, used, max, atLimit: used >= max });
