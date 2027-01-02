<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import type { Conversation } from "@chatbot-ai/shared";
import { Select } from "@chatbot-ai/ui/components";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";

const { t } = useI18n();

/** The agent's model is what the chat follows until one is picked here. */
const props = defineProps<{ conversation: Conversation; agentModelId?: string | null }>();
const { setModel } = useConversations();
const { models, load } = useModels();
// An admin may have changed the list while this tab was in the background.
const reload = () => {
  if (document.visibilityState === "visible") load();
};
onMounted(() => {
  load();
  window.addEventListener("focus", reload);
  document.addEventListener("visibilitychange", reload);
});
onUnmounted(() => {
  window.removeEventListener("focus", reload);
  document.removeEventListener("visibilitychange", reload);
});

const isSaving = ref(false);
const hasFailed = ref(false);
// Drawn again after a refused change, so that it shows the saved model.
const attempt = ref(0);

const options = computed(() => {
  const standard = models.value.find(({ isDefault }) => isDefault);
  const ofAgent = models.value.find(({ id }) => id === props.agentModelId);
  const { modelId } = props.conversation;
  const isGone = modelId !== null && !models.value.some(({ id }) => id === modelId);
  return [
    {
      value: "",
      label: ofAgent
        ? t("models.agentNamed", { model: ofAgent.label })
        : standard
          ? t("models.defaultNamed", { model: standard.label })
          : t("models.default"),
    },
    ...models.value.map(({ id, label }) => ({ value: id, label })),
    ...(isGone ? [{ value: modelId, label: t("models.gone"), disabled: true }] : []),
  ];
});

const pick = async (value: string) => {
  isSaving.value = true;
  hasFailed.value = false;
  try {
    await setModel(props.conversation.id, value || null);
  } catch {
    hasFailed.value = true;
    await load();
  } finally {
    attempt.value += 1;
    isSaving.value = false;
  }
};
</script>

<template>
  <div v-if="models.length > 0" class="flex min-w-0 items-center gap-2">
    <p v-if="hasFailed" role="alert" class="text-sm text-error-700 dark:text-error-400">{{ t("models.notChanged") }}</p>
    <Select
      :key="attempt"
      :aria-label="t('models.label')"
      class="max-w-40 md:max-w-72"
      :model-value="conversation.modelId ?? ''"
      :options="options"
      :disabled="isSaving"
      @update:model-value="pick"
    />
  </div>
</template>
