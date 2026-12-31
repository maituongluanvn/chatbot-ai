<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Dialog, Field, LanguageSelect, Select } from "@chatbot-ai/ui/components";
import { computed } from "vue";
import { isTheme, setTheme, useTheme } from "../lib/theme";

const { t } = useI18n();
const { theme } = useTheme();

defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const themeOptions = computed(() => [
  { value: "system", label: t("settings.system") },
  { value: "light", label: t("settings.light") },
  { value: "dark", label: t("settings.dark") },
]);

const pickTheme = (value: string) => {
  if (isTheme(value)) setTheme(value);
};
</script>

<template>
  <Dialog :title="t('settings.title')" :open="open" close-on-backdrop @close="emit('close')">
    <div class="space-y-4">
      <Field :label="t('settings.theme')">
        <Select :model-value="theme" :options="themeOptions" @update:model-value="pickTheme" />
      </Field>
      <Field :label="t('ui.language')">
        <LanguageSelect />
      </Field>
    </div>
  </Dialog>
</template>
