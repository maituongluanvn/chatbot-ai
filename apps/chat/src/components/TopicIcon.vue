<script setup lang="ts">
import type { Topic } from "@chatbot-ai/shared";

defineProps<{ topic: Topic | null }>();

const PATHS: Record<Topic, string> = {
  chat: "M4 5h12v8H9l-4 3v-3H4z",
  code: "M7 6l-4 4 4 4M13 6l4 4-4 4",
  writing: "M4 16l.8-3.2L13.6 4 16 6.4 7.2 15.2 4 16zM11 16h5",
  language: "M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M3 10h14M10 3c-4 4-4 10 0 14M10 3c4 4 4 10 0 14",
  math: "M6 3v6M3 6h6M12 6h5M4 12l4 4M8 12l-4 4M12 13h5M12 16h5",
  science: "M8 3h4M9 3v5l-4.5 7.5A1 1 0 0 0 5.4 17h9.2a1 1 0 0 0 .9-1.5L11 8V3M7 12h6",
  learning:
    "M10 5C8 3.5 5.5 3.5 3 4v11c2.5-.5 5-.5 7 1 2-1.5 4.5-1.5 7-1V4c-2.5-.5-5-.5-7 1zM10 5v11",
  idea: "M8 17h4M8 14c0-2-2.5-3-2.5-6a4.5 4.5 0 0 1 9 0c0 3-2.5 4-2.5 6z",
  travel: "M10 18s6-5.5 6-10a6 6 0 0 0-12 0c0 4.5 6 10 6 10zM8 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  food: "M5 3v5a2 2 0 0 0 4 0V3M7 3v14M15 17V3c-2 1-3 4-3 8h3",
  health: "M10 16.5S3 12.5 3 7.5A3.5 3.5 0 0 1 10 6a3.5 3.5 0 0 1 7 1.5c0 5-7 9-7 9z",
  money: "M3 5h14v10H3zM8 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M5.5 10h.01M14.5 10h.01",
};
</script>

<template>
  <svg
    viewBox="0 0 20 20"
    class="size-4 shrink-0 text-ink-muted"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    :data-topic="topic ?? 'chat'"
  >
    <path :d="PATHS[topic ?? 'chat']" />
  </svg>
</template>
