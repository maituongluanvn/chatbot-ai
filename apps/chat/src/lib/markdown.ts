import type { RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

export interface Block {
  /** Where the block starts in the text. It never changes while the text grows. */
  start: number;
  node: RootContent;
}

/**
 * Parses a text that grows. Text added at the end can only change the last block, so the
 * others keep their objects, and Vue does not render them again.
 */
export function createBlockParser(): (text: string) => Block[] {
  let parsed = "";
  let blocks: Block[] = [];

  return (text) => {
    if (text === parsed) return blocks;
    const kept = text.startsWith(parsed) ? blocks.slice(0, -1) : [];
    const last = kept.length > 0 ? blocks[kept.length].start : 0;
    const from = text.lastIndexOf("\n", last - 1) + 1;
    const { children } = fromMarkdown(text.slice(from), {
      extensions: [gfm()],
      mdastExtensions: [gfmFromMarkdown()],
    });
    parsed = text;
    blocks = [
      ...kept,
      ...children.map((node) => ({ start: from + (node.position?.start.offset ?? 0), node })),
    ];
    return blocks;
  };
}

/** Links come from the model. Returns null for any that is not an ordinary web or mail link. */
export function safeUrl(url: string, protocols = ["http:", "https:", "mailto:"]): string | null {
  try {
    const { protocol, href } = new URL(url);
    return protocols.includes(protocol) ? href : null;
  } catch {
    return null;
  }
}
