<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Button } from "@chatbot-ai/ui/components";
import { ref } from "vue";
import { useRouter } from "vue-router";
import { useConversations } from "../lib/use-conversations";

const { t } = useI18n();

const router = useRouter();
const { create } = useConversations();
const isStarting = ref(false);
const hasFailed = ref(false);

const startChat = async () => {
  isStarting.value = true;
  hasFailed.value = false;
  try {
    await router.push(`/c/${await create()}`);
  } catch {
    hasFailed.value = true;
  } finally {
    isStarting.value = false;
  }
};
</script>

<template>
  <main class="sky flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
    <h2 class="headline">{{ t("home.heading") }}</h2>
    <Button :disabled="isStarting" @click="startChat">{{ t("home.start") }}</Button>
    <p v-if="hasFailed" role="alert" class="text-danger">{{ t("home.startFailed") }}</p>
  </main>
</template>
