import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { trimContext } from "./context";

const user = (content: string): ModelMessage => ({ role: "user", content });
const assistant = (content: string): ModelMessage => ({ role: "assistant", content });

describe("trimContext", () => {
  it("keeps everything that fits", () => {
    const messages = [user("one"), assistant("two"), user("three")];
    expect(trimContext(messages)).toEqual(messages);
  });

  it("drops the oldest messages and starts with a user message", () => {
    const long = "x".repeat(300);
    const messages = [user(long), assistant(long), user("last question")];
    // Room for the old answer, but an answer without its question is no use.
    expect(trimContext(messages, 150)).toEqual([user("last question")]);
  });

  it("always keeps the last message", () => {
    const messages = [user("old"), user("x".repeat(1000))];
    expect(trimContext(messages, 10)).toEqual([messages[1]]);
  });
});
