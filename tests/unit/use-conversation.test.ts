import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useConversation } from "./use-conversation";

// Mock fetch globally
global.fetch = vi.fn();

describe("useConversation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it("should load messages on mount", async () => {
    const mockMessages = [
      { id: "1", role: "user" as const, content: "Hello", createdAt: Date.now() },
      { id: "2", role: "assistant" as const, content: "Hi there", createdAt: Date.now() },
    ];

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ messages: mockMessages }),
    });

    // Wrap in a component to test composable lifecycle
    const wrapper = mount({
      setup() {
        return useConversation("conv-1");
      },
      template: "<div />",
    });

    await flushPromises();

    expect(wrapper.vm.messages).toEqual(mockMessages);
  });

  it("should send a message and stream response", async () => {
    const mockMessages: any[] = [];

    (global.fetch as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ messages: mockMessages }),
      })
      .mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: vi
              .fn()
              .mockResolvedValueOnce({ value: new TextEncoder().encode("Hello "), done: false })
              .mockResolvedValueOnce({ value: new TextEncoder().encode("world"), done: false })
              .mockResolvedValueOnce({ value: undefined, done: true }),
          }),
        },
      });

    const wrapper = mount({
      setup() {
        return useConversation("conv-1");
      },
      template: "<div />",
    });

    await flushPromises();

    const { sendMessage } = wrapper.vm;
    await sendMessage("Test message");

    await flushPromises();

    expect(wrapper.vm.messages.length).toBeGreaterThan(0);
    expect(wrapper.vm.messages[wrapper.vm.messages.length - 1].role).toBe("assistant");
  });

  it("should handle errors", async () => {
    const onError = vi.fn();

    (global.fetch as any).mockRejectedValueOnce(new Error("Network error"));

    const wrapper = mount({
      setup() {
        return useConversation("conv-1", { onError });
      },
      template: "<div />",
    });

    await flushPromises();

    expect(onError).toHaveBeenCalled();
  });

  it("should stop streaming", async () => {
    (global.fetch as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ messages: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: vi.fn().mockRejectedValueOnce(new DOMException("Aborted", "AbortError")),
          }),
        },
      });

    const wrapper = mount({
      setup() {
        return useConversation("conv-1");
      },
      template: "<div />",
    });

    await flushPromises();

    const { sendMessage, stop } = wrapper.vm;

    const sendPromise = sendMessage("Test");
    await new Promise((r) => setTimeout(r, 10));
    stop();

    try {
      await sendPromise;
    } catch {
      // Expected to fail due to abort
    }

    await flushPromises();

    expect(wrapper.vm.isStreaming).toBe(false);
  });
});
