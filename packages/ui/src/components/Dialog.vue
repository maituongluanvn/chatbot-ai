<script setup lang="ts">
import { onMounted, ref, useId, useTemplateRef, watch } from "vue";

const props = defineProps<{
  open: boolean;
  title: string;
  closeOnBackdrop?: boolean;
  /** For a form with long fields. It scrolls when it is taller than the screen. */
  wide?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const titleId = useId();
const dialog = useTemplateRef("dialog");

// The native dialog keeps focus inside and returns focus after closing.
const update = () => {
  if (props.open) dialog.value?.showModal();
  else dialog.value?.close();
};
// A press on the backdrop reaches the dialog itself, as one on its padding does.
const isOutside = ({ target, clientX, clientY }: MouseEvent) => {
  if (target !== dialog.value || !dialog.value) return false;
  const { left, right, top, bottom } = dialog.value.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
};
// Both ends of the click, so that a selection dragged out of the dialog does not close it.
const startedOutside = ref(false);
const onClick = (event: MouseEvent) => {
  if (props.closeOnBackdrop && startedOutside.value && isOutside(event)) emit("close");
};
// Say so at once, so the open state cannot stay true until the native close event arrives.
const onCancel = () => emit("close");
// A close from another route while still open. A late event from before a reopening is
// ignored because the dialog is open again.
const onClose = () => {
  if (props.open && !dialog.value?.open) emit("close");
};

onMounted(update);
watch(() => props.open, update, { flush: "sync" });
</script>

<template>
  <dialog
    ref="dialog"
    :aria-labelledby="titleId"
    :class="[
      'm-auto rounded-card border border-hairline bg-raised p-6 text-ink backdrop:bg-black/50',
      wide ? 'max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto' : 'w-[min(24rem,calc(100vw-2rem))]',
    ]"
    @cancel.prevent="onCancel"
    @close="onClose"
    @mousedown="startedOutside = isOutside($event)"
    @click="onClick"
  >
    <h2 :id="titleId" class="mb-3 text-lg font-medium wrap-anywhere">{{ title }}</h2>
    <slot v-if="open" />
  </dialog>
</template>
