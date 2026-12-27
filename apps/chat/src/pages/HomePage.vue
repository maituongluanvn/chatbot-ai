<script setup lang="ts">
import { Button } from "@chatbot-ai/ui/components";
import { ref } from "vue";
import { useRouter } from "vue-router";
import { useConversations } from "../lib/use-conversations";

const router = useRouter();
const { create } = useConversations();
const isStarting = ref(false);
const failure = ref("");

const startChat = async () => {
  isStarting.value = true;
  failure.value = "";
  try {
    await router.push(`/c/${await create()}`);
  } catch {
    failure.value = "Could not start a chat. Please try again.";
  } finally {
    isStarting.value = false;
  }
};
</script>

<template>
  <main class="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
    <h2 class="text-[28px] font-semibold text-ink md:text-[40px]">What can I help with?</h2>
    <Button :disabled="isStarting" @click="startChat">Start New Chat</Button>
    <p v-if="failure" role="alert" class="text-danger">{{ failure }}</p>
  </main>
</template>
