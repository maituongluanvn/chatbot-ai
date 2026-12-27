<script setup lang="ts">
import { Button } from "@chatbot-ai/ui/components";
import { computed, ref, watch } from "vue";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";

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

watch(isBlocked, (value) => emit("change", !value), { immediate: true });

const choose = async (id: string) => {
  hasFailed.value = false;
  await setModel(props.conversationId, id).catch(() => {
    hasFailed.value = true;
  });
};
</script>

<template>
  <div v-if="isBlocked" role="alert" class="mb-2 rounded-card border border-hairline p-3 text-sm">
    <p class="text-ink">
      {{ model?.label }} cannot read images.
      <template v-if="readers.length === 0">
        No model here can, so continue without images.
      </template>
    </p>
    <div v-if="readers.length > 0" class="mt-2 flex flex-wrap gap-2">
      <Button
        v-for="{ id, label } in readers"
        :key="id"
        type="button"
        variant="secondary"
        size="sm"
        class="border border-control"
        @click="choose(id)"
      >
        Use {{ label }}
      </Button>
    </div>
    <p v-if="hasFailed" class="mt-2 text-danger">The model was not changed. Try again.</p>
  </div>
</template>
