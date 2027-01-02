<script setup lang="ts">
import type { Topic } from "@chatbot-ai/shared";
import UIcon from "@nuxt/ui/components/Icon.vue";

defineProps<{ topic: Topic | null }>();

const ICONS: Record<Topic, string> = {
  chat: "i-lucide-message-circle",
  code: "i-lucide-code",
  writing: "i-lucide-pen-line",
  language: "i-lucide-globe",
  math: "i-lucide-calculator",
  science: "i-lucide-flask-conical",
  learning: "i-lucide-book-open",
  idea: "i-lucide-lightbulb",
  travel: "i-lucide-map-pin",
  food: "i-lucide-utensils",
  health: "i-lucide-heart-pulse",
  money: "i-lucide-wallet",
};
</script>

<template>
  <UIcon
    :name="ICONS[topic ?? 'chat']"
    class="size-4 shrink-0 text-toned"
    aria-hidden="true"
    :data-topic="topic ?? 'chat'"
  />
</template>
