<script setup lang="ts">
import { isLocale, LOCALES, setLocale, useI18n } from "@chatbot-ai/i18n";
import { ref } from "vue";
import Select from "./Select.vue";

const { t, locale } = useI18n();
const hasFailed = ref(false);
// Drawn again after a failed change, so that it shows the language in use.
const attempt = ref(0);
const options = LOCALES.map(({ code, name }) => ({ value: code, label: name }));

const pick = async (value: string) => {
  if (!isLocale(value)) return;
  hasFailed.value = false;
  try {
    await setLocale(value);
  } catch {
    hasFailed.value = true;
    attempt.value += 1;
  }
};
</script>

<template>
  <div>
    <Select
      :key="attempt"
      :aria-label="t('ui.language')"
      :model-value="locale"
      :options="options"
      @update:model-value="pick"
    />
    <p v-if="hasFailed" role="alert" class="mt-2 text-sm text-error-700 dark:text-error-400">
      {{ t("ui.languageFailed") }}
    </p>
  </div>
</template>
