import type { ConversationPage } from "@chatbot-ai/shared/schemas";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMockModel } from "./models";
import { callAdmin, resetModels } from "./test-admin";
import { createConversation, env, openTab, request, withAgent } from "./test-chat";

const titleOf = async (id: string) =>
  (await env.DB.prepare("SELECT title FROM conversations WHERE id = ?").bind(id).first())?.title;

const setTitle = (id: string, title: string) =>
  env.DB.prepare("UPDATE conversations SET title = ? WHERE id = ?").bind(title, id).run();

describe("the automatic title", () => {
  let id: string;
  const logger = { info: vi.fn(), error: vi.fn() };

  const useTitles = (write: () => Promise<string>) =>
    withAgent(id, (agent) => {
      agent.createModel = (_env, model) => ({
        ...getMockModel(model.providerModelId),
        doGenerate: async () => ({
          content: [{ type: "text", text: await write() }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        }),
      });
    });

  beforeEach(async () => {
    vi.clearAllMocks();
    await resetModels();
    id = await createConversation();
    await withAgent(id, (agent) => {
      agent.logger = logger;
    });
  });

  it("is saved after the first answer, cleaned, and sent to every tab", async () => {
    await useTitles(async () => '"Baking\n  bread."');
    const [tab, other] = [await openTab(id), await openTab(id)];
    tab.send("r1", "How do I bake?");
    const frames = [tab, other].map((each) => each.waitFor(({ type }) => type === "chatbot_title"));
    for (const frame of await Promise.all(frames)) {
      expect(frame).toMatchObject({ title: "Baking bread" });
    }
    expect(await titleOf(id)).toBe("Baking bread");
  });

  it.each([
    ["food | Baking bread", "Baking bread", "food"],
    ['"Travel | Three days in Hue."', "Three days in Hue", "travel"],
    ["vim | tmux setup", "vim | tmux setup", null],
    ["<svg> | Icons", "<svg> | Icons", null],
  ])("takes only a known topic from %s", async (reply, title, icon) => {
    await useTitles(async () => reply);
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    const frame = await tab.waitFor(({ type }) => type === "chatbot_title");
    expect(frame).toMatchObject({ title, icon });
    const response = await request(`/api/conversations/${id}`, "alice");
    expect(await response.json()).toMatchObject({ title, icon });
  });

  it("never replaces a name that the user gave, even while it is being written", async () => {
    await useTitles(async () => {
      await setTitle(id, "Mine");
      return "Theirs";
    });
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith("chat.title.ended", expect.anything()),
    );
    await vi.waitFor(async () => {
      const row = await env.DB.prepare(
        "SELECT request_id, fields FROM server_logs WHERE event = 'chat.title.ended'",
      ).first<{ request_id: string | null; fields: string }>();
      expect(row?.request_id).toBe("r1");
      const fields = JSON.parse(row?.fields ?? "{}");
      expect(fields).toMatchObject({
        conversationId: id,
        latencyMs: expect.any(Number),
      });
      expect(typeof fields.modelId).toBe("string");
    });
    expect(await titleOf(id)).toBe("Mine");
  });

  it("does not disturb the chat when it fails, and logs no message text", async () => {
    await useTitles(async () => {
      throw new Error("echo: my secret");
    });
    const tab = await openTab(id);
    tab.send("r1", "my secret");
    expect((await tab.waitForEnd("r1")).error).not.toBe(true);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledOnce(), { timeout: 8000 });
    expect(logger.error).toHaveBeenCalledWith("chat.title.failed", {
      conversationId: id,
      requestId: "r1",
      error: "Error",
    });

    tab.send("r2", "Again");
    expect((await tab.waitForEnd("r2")).error).not.toBe(true);
    expect(await titleOf(id)).toBeNull();
  }, 15_000);

  it("uses the title model while it is enabled, and the default otherwise", async () => {
    const createModel = vi.fn((_env: unknown, model: { providerModelId: string }) =>
      getMockModel(model.providerModelId),
    );
    await withAgent(id, (agent) => {
      agent.createModel = createModel;
    });
    await callAdmin("/settings", "PATCH", { titleModelId: "qwen3.8-27b" });
    const tab = await openTab(id);
    const models = () => createModel.mock.calls.map(([, model]) => model.providerModelId);

    tab.send("r1", "Hello");
    await vi.waitFor(() =>
      expect(models()).toEqual(["@cf/openai/gpt-oss-120b", "@cf/qwen/qwen3.8-27b"]),
    );
    await vi.waitFor(async () => expect(await titleOf(id)).toBe("Mock title"));

    await env.DB.prepare("UPDATE conversations SET title = NULL WHERE id = ?").bind(id).run();
    await callAdmin("/models/qwen3.8-27b", "PATCH", { enabled: false });
    createModel.mockClear();
    tab.send("r2", "Hello");
    await vi.waitFor(() =>
      expect(models()).toEqual(["@cf/openai/gpt-oss-120b", "@cf/openai/gpt-oss-120b"]),
    );
  });
});

describe("searching titles", () => {
  const search = async (userId: string, q: string) => {
    const response = await request(`/api/conversations?q=${encodeURIComponent(q)}`, userId);
    return (await response.json<ConversationPage>()).conversations.map(({ title }) => title);
  };

  it("finds part of a title, and only in the user's own chats", async () => {
    for (const title of ["Baking bread", "100% rye", "Rye_bread"]) {
      await setTitle(await createConversation("baker"), title);
    }
    await setTitle(await createConversation("bob"), "Bread of bob");
    await createConversation("baker");

    expect((await search("baker", "BREAD")).sort()).toEqual(["Baking bread", "Rye_bread"]);
    expect(await search("baker", "%")).toEqual(["100% rye"]);
    expect(await search("baker", "_")).toEqual(["Rye_bread"]);
    expect(await search("baker", "bob")).toEqual([]);
  });
});
