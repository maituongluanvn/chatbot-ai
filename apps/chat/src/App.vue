<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Button } from "@chatbot-ai/ui/components";
import UApp from "@nuxt/ui/components/App.vue";
import { en as uiEn, vi as uiVi } from "@nuxt/ui/locale";
import { computed } from "vue";
import { isUnavailable } from "./lib/auth";

const { t, locale } = useI18n();
/** Nuxt UI's own labels (modal close, select search, ...) follow the app language. */
const uiLocale = computed(() => (locale.value === "vi" ? uiVi : uiEn));

const reload = () => window.location.reload();
</script>

<template>
  <UApp :locale="uiLocale">
    <main
      v-if="isUnavailable"
      class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-default p-6 text-center text-default"
    >
      <h1 class="text-2xl font-bold text-highlighted sm:text-3xl">{{ t("app.unavailable") }}</h1>
      <p role="alert" class="max-w-md text-toned">
        {{ t("app.unavailableHelp") }}
      </p>
      <Button @click="reload">{{ t("ui.tryAgain") }}</Button>
    </main>
    <RouterView v-else />
  </UApp>
</template>
