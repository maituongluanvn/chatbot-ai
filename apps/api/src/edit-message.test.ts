import { beforeEach, describe, expect, it, vi } from "vitest";
import { createConversation, env, openTab, savedMessages, textOf, withAgent } from "./test-chat";

type Tab = Awaited<ReturnType<typeof openTab>>;

let id: string;
let tab: Tab;

const saved = async () => (await savedMessages(id)).map(textOf);
const expectSaved = (texts: string[]) =>
  vi.waitFor(async () => expect(await saved()).toEqual(texts));
const answer = (text: string) => `Mock response to: ${text}`;

const ask = async (requestId: string, text: string, body = {}) => {
  tab.send(requestId, text, body);
  return tab.waitForEnd(requestId);
};
const isRefused = async (requestId: string) => (await tab.waitForEnd(requestId)).error === true;

beforeEach(async () => {
  // All tests send as one user, together more than the limit for a minute.
  await env.DB.prepare("DELETE FROM rate_limit").run();
  id = await createConversation();
  tab = await openTab(id);
  await ask("r1", "one");
  await ask("r2", "two");
  await expectSaved(["one", answer("one"), "two", answer("two")]);
});

describe("editing a message", () => {
  it("replaces it and everything after it, in every tab", async () => {
    const other = await openTab(id);
    await ask("r3", "ONE", { replaces: "message-r1" });
    await expectSaved(["ONE", answer("ONE")]);
    await other.waitFor(
      (frame) => frame.messages?.map(textOf).join() === ["ONE", answer("ONE")].join(),
    );
  });

  it("keeps what came before it", async () => {
    await ask("r3", "TWO", { replaces: "message-r2" });
    await expectSaved(["one", answer("one"), "TWO", answer("TWO")]);
  });

  it("refuses an answer, an unknown message or a used ID, and removes nothing", async () => {
    const before = await saved();
    const [, reply] = await savedMessages(id);
    await ask("r3", "x", { replaces: reply.id });
    await ask("r4", "x", { replaces: "nope" });
    tab.send("r1", "x", { replaces: "message-r2" });
    expect(await isRefused("r3")).toBe(true);
    expect(await isRefused("r4")).toBe(true);
    await tab.waitFor((frame) => frame.id === "r1" && frame.error === true);
    expect(await saved()).toEqual(before);
  });
});

describe("regenerating an answer", () => {
  it("replaces the last answer", async () => {
    const last = (await savedMessages(id)).at(-1);
    tab.regenerate("r3", last?.id ?? "");
    await tab.waitForEnd("r3");
    await expectSaved(["one", answer("one"), "two", answer("two")]);
    await vi.waitFor(async () => expect((await savedMessages(id)).at(-1)?.id).not.toBe(last?.id));
  });

  it("removes everything after an earlier answer", async () => {
    const [, first] = await savedMessages(id);
    tab.regenerate("r3", first.id);
    await tab.waitForEnd("r3");
    await expectSaved(["one", answer("one")]);
  });

  it("answers a user message that has no answer", async () => {
    tab.regenerate("r3", "message-r1");
    await tab.waitForEnd("r3");
    await expectSaved(["one", answer("one")]);
  });

  it("refuses an unknown message", async () => {
    const before = await saved();
    tab.regenerate("r3", "nope");
    expect(await isRefused("r3")).toBe(true);
    expect(await saved()).toEqual(before);
  });
});

describe("a change that may not happen now", () => {
  it("is refused while an answer is being written", async () => {
    const long = Array.from({ length: 40 }, (_, index) => `word${index}`).join(" ");
    tab.send("r3", long);
    await tab.waitFor((frame) => frame.body?.includes("word2") === true);
    tab.send("r4", "x", { replaces: "message-r1" });
    expect(await isRefused("r4")).toBe(true);
    await tab.waitForEnd("r3");
    await expectSaved(["one", answer("one"), "two", answer("two"), long, answer(long)]);
  });

  it("removes nothing for a banned user or a deleted conversation", async () => {
    const before = await withAgent(id, (agent) => agent.countMessages());
    await env.DB.prepare("UPDATE user SET banned = 1 WHERE id = 'alice'").run();
    await ask("r3", "x", { replaces: "message-r1" });
    await env.DB.prepare("UPDATE user SET banned = 0 WHERE id = 'alice'").run();
    await env.DB.prepare("UPDATE conversations SET deleted_at = 1 WHERE id = ?").bind(id).run();
    await ask("r4", "x", { replaces: "message-r1" });
    expect(await isRefused("r3")).toBe(true);
    expect(await isRefused("r4")).toBe(true);
    expect(await withAgent(id, (agent) => agent.countMessages())).toBe(before);
  });
});
