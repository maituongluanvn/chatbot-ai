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
  const isStreaming = computed(() => isInFlight.value);

  // AbortController for cancellation
  const abortController = shallowRef<AbortController | null>(null);

  // Identifies the newest load, so a slow response cannot overwrite a later one.
  let latestLoad = 0;

  /**
   * Load messages from the server
   */
  const loadMessages = async () => {
    latestLoad += 1;
    const load = latestLoad;

    isLoading.value = true;
    try {
      const response = await fetch(`/api/conversations/${resolvedConversationId.value}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = (await response.json()) as { messages?: Message[] };
      if (load !== latestLoad) return;
      messages.value = Array.isArray(data.messages) ? data.messages : [];
      error.value = null;
    } catch (err) {
      if (load !== latestLoad) return;
      const error_ = err instanceof Error ? err : new Error(String(err));
      error.value = error_;
      onError?.(error_);
    } finally {
      if (load === latestLoad) isLoading.value = false;
    }
  };

  /**
   * Move the streamed text, complete or partial, into the message list
   */
  const commitStreamingMessage = () => {
    if (!streamingMessage.value) return;
    messages.value.push({
      id: `msg-${Date.now()}-${Math.random()}`,
      role: "assistant",
      content: streamingMessage.value,
      createdAt: Date.now(),
    });
    streamingMessage.value = "";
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

    const controller = new AbortController();
    abortController.value = controller;
    // False once the conversation changed; this request must then leave the state alone.
    const isCurrent = () => abortController.value === controller;

    try {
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

      if (!isCurrent()) return;
      isConnecting.value = false;

      // Read the stream
      const decoder = new TextDecoder();
      let done = false;

      while (!done) {
        const { value, done: streamDone } = await reader.read();
        done = streamDone;
        if (!isCurrent()) return;

        // The last call flushes a character that was split between chunks.
        streamingMessage.value += decoder.decode(value, { stream: !done });
      }

      // Add assistant message when stream completes
      commitStreamingMessage();
    } catch (err) {
      if (!isCurrent()) return;

      // Stopped or failed: keep the partial answer, as the server does.
      commitStreamingMessage();
      if (!controller.signal.aborted) {
        const error_ = err instanceof Error ? err : new Error(String(err));
        error.value = error_;
        onError?.(error_);
      }
    } finally {
      if (isCurrent()) {
        isConnecting.value = false;
        isInFlight.value = false;
        abortController.value = null;
      }
    }
  };

  /**
   * Stop the current stream. sendMessage then keeps the partial answer.
   */
  const stop = () => {
    abortController.value?.abort();
  };

  /**
   * Clear the conversation
   */
  const clear = () => {
    stop();
    abortController.value = null; // Detach the request, so its partial answer is dropped.
    isConnecting.value = false;
    isInFlight.value = false;
    messages.value = [];
    streamingMessage.value = "";
    error.value = null;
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

    clear();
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
