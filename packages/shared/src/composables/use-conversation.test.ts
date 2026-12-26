import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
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
});
