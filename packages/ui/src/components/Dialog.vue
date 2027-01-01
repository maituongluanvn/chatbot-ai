<script setup lang="ts">
import UModal from "@nuxt/ui/components/Modal.vue";
import { nextTick, watch } from "vue";

const props = defineProps<{
  open: boolean;
  title: string;
  /** For a form with long fields. It scrolls when it is taller than the screen. */
  wide?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const onUpdateOpen = (value: boolean) => {
  if (!value) emit("close");
};

const isInDialog = (element: Element | null) =>
  Boolean(element?.closest('[role="dialog"], [role="alertdialog"]'));

/**
 * The element that opened the dialog. Nuxt UI returns focus to it only after the closing
 * animation, so a quick Escape then Enter would hit the dialog instead of the trigger. Return
 * focus as soon as the dialog starts closing, and move it back inside if it reopens at once.
 */
let trigger: HTMLElement | null = null;

const restoreFocus = () => {
  const element = trigger;
  trigger = null;
  if (!element?.isConnected) return;
  const active = document.activeElement;
  if (active && active !== document.body && !isInDialog(active)) return;
  element.focus();
};

const focusDialog = () => {
  const content = document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]');
  if (!content) return;
  const active = document.activeElement;
  if (active instanceof Node && content.contains(active)) return;
  const first = content.querySelector<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  (first ?? content).focus();
};

watch(
  () => props.open,
  async (open, before) => {
    if (open) {
      if (!before) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body && !isInDialog(active)) {
          trigger = active;
        }
      }
      await nextTick();
      if (props.open) focusDialog();
      return;
    }
    if (!before) return;
    await nextTick();
    if (!props.open) restoreFocus();
  },
  { immediate: true, flush: "sync" },
);
</script>

<template>
  <UModal
    :open="open"
    :title="title"
    :ui="wide ? { content: 'sm:max-w-2xl' } : undefined"
    @update:open="onUpdateOpen"
  >
    <template #body>
      <slot />
    </template>
    <template v-if="$slots.footer" #footer>
      <slot name="footer" />
    </template>
  </UModal>
</template>
