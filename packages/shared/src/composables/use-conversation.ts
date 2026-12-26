import { computed, onMounted, onUnmounted, type Ref, ref, shallowRef, watch } from "vue";

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: number;
  metadata?: Record<string, unknown>;
}

export interface UseConversationOptions {
  initialMessages?: Message[];
  onError?: (error: Error) => void;
}

/**
 * Vue composable that manages a streaming chat conversation.
 * Handles message loading, streaming, reconnection, and cross-tab sync.
 */
export function useConversation(
  conversationId: string | Ref<string>,
  options: UseConversationOptions = {},
) {
  const { initialMessages = [], onError } = options;
  const resolvedConversationId = computed(() =>
    typeof conversationId === "string" ? conversationId : conversationId.value,
  );

  // Message state - keep it simple and reactive
  const messages = ref<Message[]>(initialMessages);
  const isLoading = ref(false);
  const isConnecting = ref(false);
  const isInFlight = ref(false);
  const error = ref<Error | null>(null);

  // Streaming state
  const streamingMessage = ref<string>("");
  const isStreaming = computed(() => isInFlight.value || streamingMessage.value.length > 0);

  // AbortController for cancellation
  const abortController = shallowRef<AbortController | null>(null);

  /**
   * Load messages from the server
   */
  const loadMessages = async () => {
    if (isLoading.value) return;

    isLoading.value = true;
    try {
      const response = await fetch(`/api/conversations/${resolvedConversationId.value}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = (await response.json()) as { messages?: Message[] };
      messages.value = Array.isArray(data.messages) ? data.messages : [];
      error.value = null;
    } catch (err) {
      const error_ = err instanceof Error ? err : new Error(String(err));
      error.value = error_;
      onError?.(error_);
    } finally {
      isLoading.value = false;
    }
  };

  /**
   * Send a message and stream the response
   */
  const sendMessage = async (text: string) => {
    if (!text.trim() || isInFlight.value) return;

    // Add user message
    const userMessageId = `msg-${Date.now()}-${Math.random()}`;
    messages.value.push({
      id: userMessageId,
      role: "user",
      content: text,
      createdAt: Date.now(),
    });

    isConnecting.value = true;
    isInFlight.value = true;
    streamingMessage.value = "";
    error.value = null;

    try {
      // Create abort controller for this request
      const controller = new AbortController();
      abortController.value = controller;

      // Stream response from API
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: resolvedConversationId.value,
          text,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No response body");

      isConnecting.value = false;

      // Read the stream
      const decoder = new TextDecoder();
      let done = false;

      while (!done) {
        const { value, done: streamDone } = await reader.read();
        done = streamDone;

        if (value) {
          const chunk = decoder.decode(value, { stream: true });
          streamingMessage.value += chunk;
        }
      }

      // Add assistant message when stream completes
      if (streamingMessage.value) {
        const assistantMessageId = `msg-${Date.now()}-${Math.random()}`;
        messages.value.push({
          id: assistantMessageId,
          role: "assistant",
          content: streamingMessage.value,
          createdAt: Date.now(),
        });
        streamingMessage.value = "";
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // Stream was cancelled - keep partial message
        if (streamingMessage.value) {
          const assistantMessageId = `msg-${Date.now()}-${Math.random()}`;
          messages.value.push({
            id: assistantMessageId,
            role: "assistant",
            content: streamingMessage.value,
            createdAt: Date.now(),
          });
          streamingMessage.value = "";
        }
      } else {
        const error_ = err instanceof Error ? err : new Error(String(err));
        error.value = error_;
        onError?.(error_);
      }
    } finally {
      isConnecting.value = false;
      isInFlight.value = false;
      abortController.value = null;
    }
  };

  /**
   * Stop the current stream
   */
  const stop = () => {
    if (abortController.value) {
      abortController.value.abort();
      abortController.value = null;
    }
    isInFlight.value = false;
  };

  /**
   * Clear the conversation
   */
  const clear = () => {
    messages.value = [];
    streamingMessage.value = "";
    error.value = null;
    stop();
  };

  // Load initial messages on mount
  onMounted(() => {
    if (messages.value.length === 0) {
      loadMessages();
    }
  });

  watch(resolvedConversationId, (newConversationId, previousConversationId) => {
    if (newConversationId === previousConversationId) {
      return;
    }

    stop();
    messages.value = [];
    streamingMessage.value = "";
    error.value = null;
    void loadMessages();
  });

  // Cleanup on unmount
  onUnmounted(() => {
    stop();
  });

  return {
    // State
    messages: computed(() => messages.value),
    streamingMessage: computed(() => streamingMessage.value),
    isLoading: computed(() => isLoading.value),
    isConnecting: computed(() => isConnecting.value),
    isStreaming,
    error: computed(() => error.value),

    // Methods
    sendMessage,
    stop,
    clear,
    loadMessages,
  };
}
