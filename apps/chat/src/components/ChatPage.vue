<template>
  <div class="flex flex-col h-screen bg-canvas">
    <!-- Header -->
    <header class="border-b border-hairline bg-canvas">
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
        <div v-if="error" role="alert" class="p-4 rounded-card border border-danger">
          <p class="text-danger">Error: {{ error.message }}</p>
        </div>

        <!-- Messages list -->
        <div v-for="message in messages" :key="message.id" class="mb-4">
          <div :class="[
            'p-4 rounded-card border border-hairline',
            message.role === 'user'
              ? 'bg-surface ml-12 mr-0'
              : 'bg-canvas ml-0 mr-12'
          ]">
            <p class="text-sm font-semibold text-ink mb-2">
              {{ message.role === 'user' ? 'You' : 'Assistant' }}
            </p>
            <p class="text-ink whitespace-pre-wrap">{{ message.content }}</p>
          </div>
        </div>

        <!-- Streaming message -->
        <div v-if="isStreaming" class="mb-4">
          <div class="p-4 rounded-card border border-hairline bg-canvas ml-0 mr-12">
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
    <footer class="border-t border-hairline bg-canvas">
      <div class="max-w-4xl mx-auto px-4 py-4">
        <form @submit.prevent="handleSend" class="flex gap-2">
          <Input
            v-model="inputText"
            placeholder="Type a message..."
            aria-label="Message"
            :maxlength="MAX_MESSAGE_LENGTH"
            :disabled="isStreaming || isLoading"
            class="flex-1"
          />
          <Button
            type="submit"
            :disabled="!isStreaming && (isLoading || !inputText.trim())"
          >
            {{ isStreaming ? 'Stop' : 'Send' }}
          </Button>
        </form>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { MAX_MESSAGE_LENGTH, useConversation } from "@chatbot-ai/shared";
import { Button, Input } from "@chatbot-ai/ui/components";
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
