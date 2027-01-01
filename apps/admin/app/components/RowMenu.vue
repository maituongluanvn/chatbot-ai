<script setup lang="ts">
import { Button } from "@chatbot-ai/ui/components";
import UIcon from "@nuxt/ui/components/Icon.vue";
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";

const props = defineProps<{ label: string; disabled?: boolean }>();

const isOpen = ref(false);
const root = useTemplateRef<HTMLElement>("root");
const triggerWrap = useTemplateRef<HTMLElement>("triggerWrap");
const menu = useTemplateRef<HTMLElement>("menu");
const position = ref({ top: 0, left: 0 });

const trigger = () => triggerWrap.value?.querySelector<HTMLButtonElement>("button");
const items = () => [
  ...(menu.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
];

/** Keeps the fixed menu inside the viewport, flipping above when the bottom is close. */
const place = () => {
  const button = trigger();
  const element = menu.value;
  if (!button || !element) return;
  const gap = 4;
  const margin = 8;
  const rect = button.getBoundingClientRect();
  const { width, height } = element.getBoundingClientRect();
  const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - margin - width));
  let top = rect.bottom + gap;
  if (top + height > window.innerHeight - margin) top = rect.top - gap - height;
  top = Math.max(margin, Math.min(top, window.innerHeight - margin - height));
  position.value = { top, left };
};

const focusFirst = (last = false) => {
  const list = items();
  (last ? list[list.length - 1] : list[0])?.focus();
};

const close = (returnFocus: boolean) => {
  if (!isOpen.value) return;
  isOpen.value = false;
  if (returnFocus) trigger()?.focus();
};

const open = async (last = false) => {
  if (props.disabled) return;
  isOpen.value = true;
  await nextTick();
  place();
  focusFirst(last);
};

const toggle = () => {
  if (isOpen.value) close(true);
  else void open();
};

const onTriggerKeydown = (event: KeyboardEvent) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const last = event.key === "ArrowUp";
  if (isOpen.value) focusFirst(last);
  else void open(last);
};

const onMenuKeydown = (event: KeyboardEvent) => {
  const list = items();
  const index = list.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close(true);
  } else if (event.key === "Tab") {
    close(false);
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (list.length === 0) return;
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next =
      index < 0 ? (step > 0 ? 0 : list.length - 1) : (index + step + list.length) % list.length;
    list[next]?.focus();
  } else if (event.key === "Home") {
    event.preventDefault();
    list[0]?.focus();
  } else if (event.key === "End") {
    event.preventDefault();
    list[list.length - 1]?.focus();
  }
};

const onMenuClick = (event: MouseEvent) => {
  if ((event.target as HTMLElement).closest('[role="menuitem"]')) close(true);
};

const onPointerDown = (event: PointerEvent) => {
  if (!root.value?.contains(event.target as Node)) close(false);
};

const unlisten = () => {
  document.removeEventListener("pointerdown", onPointerDown, true);
  window.removeEventListener("resize", place);
  window.removeEventListener("scroll", place, true);
};

watch(isOpen, (open) => {
  if (open) {
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
  } else {
    unlisten();
  }
});
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) close(false);
  },
);
onBeforeUnmount(unlisten);
</script>

<template>
  <div ref="root" class="inline-flex">
    <span ref="triggerWrap" class="inline-flex">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        :disabled="disabled"
        :aria-label="`More for ${label}`"
        aria-haspopup="menu"
        :aria-expanded="isOpen"
        @click="toggle"
        @keydown="onTriggerKeydown"
      >
        <UIcon name="i-lucide-ellipsis" class="size-4 shrink-0" aria-hidden="true" />
      </Button>
    </span>
    <div
      v-if="isOpen"
      ref="menu"
      role="menu"
      :aria-label="`Actions for ${label}`"
      class="fixed z-30 flex min-w-44 max-w-[calc(100vw-1rem)] flex-col rounded-lg border border-default bg-default p-1 shadow-lg"
      :style="{ top: `${position.top}px`, left: `${position.left}px` }"
      @keydown="onMenuKeydown"
      @click="onMenuClick"
    >
      <slot />
    </div>
  </div>
</template>
