import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Ref, ref } from "vue";
import { useConversation } from "./use-conversation";

globalThis.fetch = vi.fn();

describe("useConversation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it("loads messages on mount", async () => {
    const mockMessages = [
      { id: "1", role: "user" as const, content: "Hello", createdAt: Date.now() },
      { id: "2", role: "assistant" as const, content: "Hi there", createdAt: Date.now() },
    ];

    vi.mocked(globalThis.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ messages: mockMessages }),
    } as Response);

    const wrapper = mount({
      setup() {
        return useConversation("conv-1");
      },
      template: "<div />",
    });

    await flushPromises();
    expect(wrapper.vm.messages).toEqual(mockMessages);
  });

  it("reloads when the conversation id changes", async () => {
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ messages: [{ id: "a", role: "user", content: "A" }] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ messages: [{ id: "b", role: "user", content: "B" }] }),
      } as Response);

    const id = ref("conv-a");
    const wrapper = mount({
      setup() {
        return useConversation(id);
      },
      template: "<div />",
    });
    await flushPromises();

    id.value = "conv-b";
    await flushPromises();

    const updatedMessages = wrapper.vm.messages as Array<{ id: string }>;
    expect(updatedMessages[0].id).toBe("b");
  });

  const mountConversation = async (id: string | Ref<string>) => {
    let chat!: ReturnType<typeof useConversation>;
    mount({
      setup() {
        chat = useConversation(id);
        return () => null;
      },
    });
    await flushPromises();
    return chat;
  };

  const historyResponse = (...ids: string[]) =>
    Response.json({ messages: ids.map((id) => ({ id, role: "user", content: id })) });

  /** An answer the test controls, which fails like fetch does when it is aborted. */
  const mockAnswer = () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(globalThis.fetch).mockImplementationOnce(async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
        },
      });
      init?.signal?.addEventListener("abort", () =>
        stream.error(new DOMException("Aborted", "AbortError")),
      );
      return new Response(body);
    });
    return {
      send: (text: string) => stream.enqueue(new TextEncoder().encode(text)),
      fail: () => stream.error(new TypeError("network error")),
    };
  };

  it("ignores a slow response for the previous conversation", async () => {
    let resolveFirst!: (response: Response) => void;
    vi.mocked(globalThis.fetch)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce(historyResponse("b"));
    const id = ref("conv-a");
    const chat = await mountConversation(id);

    id.value = "conv-b";
    await flushPromises();
    resolveFirst(historyResponse("a"));
    await flushPromises();

    expect(chat.messages.value.map((m) => m.id)).toEqual(["b"]);
    expect(chat.isLoading.value).toBe(false);
  });

  it("keeps the partial answer and stays usable after a stream error", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyResponse());
    const chat = await mountConversation("conv-1");
    const answer = mockAnswer();
    const sending = chat.sendMessage("Hello");
    await flushPromises();
    answer.send("Partial");
    await flushPromises();
    answer.fail();
    await sending;

    expect(chat.messages.value.map((m) => m.content)).toEqual(["Hello", "Partial"]);
    expect(chat.error.value?.message).toBe("network error");
    expect(chat.isStreaming.value).toBe(false);
  });

  it("keeps the partial answer without an error after Stop", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyResponse());
    const chat = await mountConversation("conv-1");
    const answer = mockAnswer();
    const sending = chat.sendMessage("Hello");
    await flushPromises();
    answer.send("Partial");
    await flushPromises();
    chat.stop();
    await sending;

    expect(chat.messages.value.map((m) => m.content)).toEqual(["Hello", "Partial"]);
    expect(chat.error.value).toBeNull();
    expect(chat.isStreaming.value).toBe(false);
  });

  it("drops a running answer when the conversation changes", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyResponse());
    const id = ref("conv-a");
    const chat = await mountConversation(id);
    const answer = mockAnswer();
    const sending = chat.sendMessage("Hello");
    await flushPromises();
    answer.send("Partial");
    await flushPromises();
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyResponse("b"));
    id.value = "conv-b";
    await sending;
    await flushPromises();

    expect(chat.messages.value.map((m) => m.id)).toEqual(["b"]);
    expect(chat.streamingMessage.value).toBe("");
    expect(chat.isStreaming.value).toBe(false);
  });
});
