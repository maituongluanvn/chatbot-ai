import { type ModelMessage, pruneMessages } from "ai";

export const MAX_CONTEXT_TOKENS = 32_000;

const encoder = new TextEncoder();

// There is no tokenizer for every open model. Three bytes a token errs on the high side.
const estimateTokens = (message: ModelMessage): number =>
  Math.ceil(encoder.encode(JSON.stringify(message.content)).length / 3);

/**
 * The newest messages that fit the budget, starting with a user message. The last
 * message is always kept. Only what the model sees is trimmed; storage keeps it all.
 */
export function trimContext(
  messages: ModelMessage[],
  maxTokens: number = MAX_CONTEXT_TOKENS,
): ModelMessage[] {
  const pruned = pruneMessages({
    messages,
    reasoning: "before-last-message",
    emptyMessages: "remove",
  });

  const last = pruned.length - 1;
  let start = pruned.length;
  let tokens = 0;
  while (start > 0) {
    tokens += estimateTokens(pruned[start - 1]);
    if (tokens > maxTokens && start <= last) break;
    start -= 1;
  }
  while (start < last && pruned[start].role !== "user") start += 1;

  return pruned.slice(start);
}
