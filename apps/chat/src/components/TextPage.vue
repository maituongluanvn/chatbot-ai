<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";

const { t } = useI18n();
defineProps<{ title: string }>();
</script>

<template>
  <main class="mx-auto min-h-dvh max-w-2xl bg-default px-6 py-10 text-default">
    <RouterLink
      to="/"
      class="text-sm text-primary-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400"
    >
      {{ t("page.back") }}
    </RouterLink>
    <h1 class="mt-6 mb-6 text-2xl font-bold text-highlighted sm:text-3xl">{{ title }}</h1>
    <div class="space-y-6"><slot /></div>
  </main>
</template>
