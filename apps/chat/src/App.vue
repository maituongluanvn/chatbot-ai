<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Button } from "@chatbot-ai/ui/components";
import UApp from "@nuxt/ui/components/App.vue";
import { isUnavailable } from "./lib/auth";

const { t } = useI18n();

const reload = () => window.location.reload();
</script>

<template>
  <UApp>
    <main
      v-if="isUnavailable"
      class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas p-6 text-center"
    >
      <h1 class="headline">{{ t("app.unavailable") }}</h1>
      <p role="alert" class="text-ink-muted">
        {{ t("app.unavailableHelp") }}
      </p>
      <Button @click="reload">{{ t("ui.tryAgain") }}</Button>
    </main>
    <RouterView v-else />
  </UApp>
</template>
