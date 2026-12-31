import type { ChatMessage } from "@chatbot-ai/shared/schemas";

const EXCERPT_LENGTH = 2000;

/** The text of a message, with the names of its files in place of their content. */
export const excerpt = (message?: ChatMessage): string =>
  (message?.parts ?? [])
    .map((part) =>
      part.type === "text" ? part.text : part.type === "data-file" ? `[${part.data.name}] ` : "",
    )
    .join("")
    .slice(0, EXCERPT_LENGTH);
