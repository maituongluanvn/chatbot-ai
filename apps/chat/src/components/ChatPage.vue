<template>
  <div class="flex flex-col h-screen bg-surface">
    <!-- Header -->
    <header class="border-b border-border bg-surface-hover">
      <div class="max-w-4xl mx-auto px-4 py-4">
        <h1 class="text-lg font-semibold text-ink">Chat</h1>
      </div>
    </header>

    <!-- Messages -->
    <main class="flex-1 overflow-y-auto">
      <div class="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <!-- Loading state -->
        <div v-if="isLoading && messages.length === 0" class="flex items-center justify-center py-12">
          <div class="text-ink-muted">Loading conversation...</div>
        </div>

        <!-- Error state -->
        <div v-if="error" role="alert" class="p-4 bg-red-50 dark:bg-red-950 rounded-lg border border-red-200 dark:border-red-800">
          <p class="text-red-800 dark:text-red-200">Error: {{ error.message }}</p>
        </div>

        <!-- Messages list -->
        <div v-for="message in messages" :key="message.id" class="mb-4">
          <div :class="[
            'p-4 rounded-lg',
            message.role === 'user'
              ? 'bg-blue-50 dark:bg-blue-950 ml-12 mr-0'
              : 'bg-gray-100 dark:bg-gray-800 ml-0 mr-12'
          ]">
            <p class="text-sm font-semibold text-ink mb-2">
              {{ message.role === 'user' ? 'You' : 'Assistant' }}
            </p>
            <p class="text-ink whitespace-pre-wrap">{{ message.content }}</p>
          </div>
        </div>

        <!-- Streaming message -->
        <div v-if="isStreaming" class="mb-4">
          <div class="p-4 rounded-lg bg-gray-100 dark:bg-gray-800 ml-0 mr-12">
            <p class="text-sm font-semibold text-ink mb-2">Assistant</p>
            <p class="text-ink whitespace-pre-wrap">{{ streamingMessage }}</p>
            <div role="status" class="mt-2 text-ink-muted text-sm">{{ streamingStatus }}</div>
          </div>
        </div>

        <!-- Empty state -->
        <div v-if="!isLoading && messages.length === 0 && !isStreaming && !error" class="flex items-center justify-center py-12">
          <div class="text-center">
            <p class="text-ink-muted mb-2">No messages yet</p>
            <p class="text-ink-muted text-sm">Start a conversation by typing below</p>
          </div>
        </div>
      </div>
    </main>

    <!-- Input -->
    <footer class="border-t border-border bg-surface-hover">
      <div class="max-w-4xl mx-auto px-4 py-4">
        <form @submit.prevent="handleSend" class="flex gap-2">
          <input
            v-model="inputText"
            type="text"
            placeholder="Type a message..."
            aria-label="Message"
            :maxlength="MAX_MESSAGE_LENGTH"
            :disabled="isStreaming || isLoading"
            class="flex-1 px-4 py-2 rounded-lg border border-border bg-surface text-ink placeholder-ink-muted disabled:opacity-50"
          />
          <button
            type="submit"
            :disabled="!isStreaming && (isLoading || !inputText.trim())"
            class="px-6 py-2 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-blue-700"
          >
            {{ isStreaming ? 'Stop' : 'Send' }}
          </button>
        </form>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { MAX_MESSAGE_LENGTH, useConversation } from "@chatbot-ai/shared";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";

const route = useRoute();
const conversationId = computed(() => route.params.id as string);

const inputText = ref("");

const {
  messages,
  streamingMessage,
  isLoading,
  isConnecting,
  isStreaming,
  error,
  sendMessage,
  stop,
} = useConversation(conversationId, {
  onError: (err: Error) => {
    console.error("Chat error:", err);
  },
});

const streamingStatus = computed(() => {
  if (isConnecting.value) return "Connecting...";
  return streamingMessage.value ? "Streaming..." : "Thinking...";
});

const handleSend = async () => {
  if (isStreaming.value) {
    stop();
  } else if (inputText.value.trim()) {
    const text = inputText.value;
    inputText.value = "";
    await sendMessage(text);
  }
};
</script>
