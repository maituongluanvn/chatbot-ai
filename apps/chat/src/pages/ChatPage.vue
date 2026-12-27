<script setup lang="ts">
import { type ChatMessage, MAX_MESSAGE_LENGTH, useConversation } from "@chatbot-ai/shared";
import { Button, Input } from "@chatbot-ai/ui/components";
import { computed, ref, watch } from "vue";
import { goToSignIn } from "../lib/auth";
import { useConversations } from "../lib/use-conversations";

const props = defineProps<{ id: string }>();
const { messages, status, error, send, stop } = useConversation(() => props.id);
const { touch } = useConversations();

watch(status, (value) => {
  if (value === "signed-out") goToSignIn();
});

const inputText = ref("");

const isAnswering = computed(() => status.value === "thinking" || status.value === "streaming");
const canSend = computed(() => status.value === "ready" || status.value === "error");

const progress = computed(() => {
  if (status.value === "connecting") return "Connecting...";
  if (status.value === "thinking") return "Thinking...";
  if (status.value === "streaming") return "Answering...";
  return "";
});

const textOf = (message: ChatMessage) =>
  message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");

const handleSubmit = () => {
  if (isAnswering.value) void stop();
  else if (send(inputText.value)) {
    inputText.value = "";
    touch(props.id);
  }
};
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <main class="flex-1 overflow-y-auto">
      <div class="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <div v-if="status === 'not-found'" class="py-12 text-center">
          <p class="text-ink mb-2">Conversation not found</p>
          <RouterLink to="/" class="text-link">Back to start</RouterLink>
        </div>

        <div v-else-if="messages.length === 0 && status === 'ready'" class="py-12 text-center">
          <p class="text-ink-muted mb-2">No messages yet</p>
          <p class="text-ink-muted text-sm">Start a conversation by typing below</p>
        </div>

        <div
          v-for="message in messages"
          :key="message.id"
          :data-role="message.role"
          :class="[
            'p-4 rounded-card border border-hairline',
            message.role === 'user' ? 'bg-surface ml-12' : 'bg-canvas mr-12',
          ]"
        >
          <p class="text-sm font-semibold text-ink mb-2">
            {{ message.role === "user" ? "You" : "Assistant" }}
          </p>
          <p class="text-ink whitespace-pre-wrap wrap-anywhere">{{ textOf(message) }}</p>
          <p v-if="message.metadata?.unavailableModel" class="mt-2 text-sm text-ink-muted">
            {{ message.metadata.unavailableModel }} is not available now, so the default model
            answered.
          </p>
        </div>

        <p role="status" class="text-ink-muted text-sm">{{ progress }}</p>

        <div v-if="error" role="alert" class="p-4 rounded-card border border-danger">
          <p class="text-danger">Error: {{ error }}</p>
        </div>
      </div>
    </main>

    <footer class="border-t border-hairline bg-canvas">
      <div class="max-w-4xl mx-auto px-4 py-4">
        <form class="flex gap-2" @submit.prevent="handleSubmit">
          <Input
            v-model="inputText"
            placeholder="Type a message..."
            aria-label="Message"
            :maxlength="MAX_MESSAGE_LENGTH"
            :disabled="!canSend"
            class="flex-1"
          />
          <Button
            type="submit"
            :disabled="!isAnswering && (!canSend || !inputText.trim())"
          >
            {{ isAnswering ? "Stop" : "Send" }}
          </Button>
        </form>
      </div>
    </footer>
  </div>
</template>
