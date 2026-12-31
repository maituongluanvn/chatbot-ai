import { type ModelMessage, pruneMessages } from "ai";

export const MAX_CONTEXT_TOKENS = 32_000;

const encoder = new TextEncoder();

/** Bytes of text as UTF-8. */
export const byteLength = (text: string): number => encoder.encode(text).length;

// There is no tokenizer for every open model. Three bytes a token errs on the high side.
export const BYTES_PER_TOKEN = 3;
// Models scale an image down, so its size in bytes says little about its tokens.
export const IMAGE_TOKENS = 1500;

/** An estimate, with the same ratio that the context budget uses. */
export const tokensOf = (text: string): number => Math.ceil(byteLength(text) / BYTES_PER_TOKEN);

const estimateTokens = ({ content }: ModelMessage): number => {
  const parts = typeof content === "string" ? [] : content;
  const images = parts.filter(({ type }) => type === "file").length;
  const rest = images > 0 ? parts.filter(({ type }) => type !== "file") : content;
  const bytes = encoder.encode(JSON.stringify(rest)).length;
  return images * IMAGE_TOKENS + Math.ceil(bytes / BYTES_PER_TOKEN);
};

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
