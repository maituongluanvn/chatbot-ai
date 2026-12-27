<script setup lang="ts">
import { onMounted, useId, useTemplateRef, watch } from "vue";

const props = defineProps<{ open: boolean; title: string }>();
const emit = defineEmits<{ close: [] }>();

const titleId = useId();
const dialog = useTemplateRef("dialog");

// The native dialog keeps focus inside, closes on Escape and returns focus afterwards.
const update = () => {
  if (props.open) dialog.value?.showModal();
  else dialog.value?.close();
};
onMounted(update);
watch(() => props.open, update, { flush: "post" });
</script>

<template>
  <dialog
    ref="dialog"
    :aria-labelledby="titleId"
    class="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-card border border-hairline bg-canvas p-6 text-ink backdrop:bg-black/50"
    @close="emit('close')"
  >
    <h2 :id="titleId" class="mb-3 text-lg font-semibold wrap-anywhere">{{ title }}</h2>
    <slot v-if="open" />
  </dialog>
</template>
