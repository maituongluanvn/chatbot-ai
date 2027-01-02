<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Button } from "@chatbot-ai/ui/components";
import UAlert from "@nuxt/ui/components/Alert.vue";
import { computed, ref, watch } from "vue";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";

const { t } = useI18n();

const props = defineProps<{ conversationId: string; needsImages: boolean }>();
/** Whether the chat's model can take the message. */
const emit = defineEmits<{ change: [canRead: boolean] }>();

const { find, setModel } = useConversations();
const { models } = useModels();
const hasFailed = ref(false);

/** Follows the server's choice: the chat's own model while it is enabled, or the default. */
const model = computed(() => {
  const chosen = find(props.conversationId)?.modelId;
  return (
    models.value.find(({ id }) => id === chosen) ?? models.value.find(({ isDefault }) => isDefault)
  );
});
// Without the list, the server decides.
const isBlocked = computed(() => props.needsImages && model.value?.supportsImages === false);
const readers = computed(() => models.value.filter(({ supportsImages }) => supportsImages));
const blockedMessage = computed(() => {
  const message = t("models.cannotRead", { model: model.value?.label ?? "" });
  return readers.value.length === 0 ? `${message} ${t("models.noReader")}` : message;
});

watch(isBlocked, (value) => emit("change", !value), { immediate: true });

const choose = async (id: string) => {
  hasFailed.value = false;
  await setModel(props.conversationId, id).catch(() => {
    hasFailed.value = true;
  });
};
</script>

<template>
  <UAlert
    v-if="isBlocked"
    role="alert"
    color="warning"
    variant="subtle"
    icon="i-lucide-triangle-exclamation-point"
    :title="blockedMessage"
    class="mb-2 text-highlighted!"
  >
    <template v-if="hasFailed" #description>
      <p class="text-sm text-error-700 dark:text-error-400">{{ t("models.changeFailed") }}</p>
    </template>
    <template v-if="readers.length > 0" #actions>
      <Button
        v-for="{ id, label } in readers"
        :key="id"
        type="button"
        variant="secondary"
        size="sm"
        @click="choose(id)"
      >
        {{ t("models.use", { model: label }) }}
      </Button>
    </template>
  </UAlert>
</template>
