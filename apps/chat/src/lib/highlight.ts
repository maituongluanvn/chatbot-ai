import type { Root } from "hast";
import { common, createLowlight } from "lowlight";

const lowlight = createLowlight(common);

/** Returns a tree of text and spans, never HTML. Null for a language it does not know. */
export const highlight = (language: string, code: string): Root | null =>
  lowlight.registered(language) ? lowlight.highlight(language, code) : null;
