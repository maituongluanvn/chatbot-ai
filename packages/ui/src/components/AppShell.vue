<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { onMounted, useTemplateRef, watch } from "vue";
import Button from "./Button.vue";

/** Navigation at the side on a wide screen, and in a drawer on a narrow one. */
const props = defineProps<{ title: string; menuOpen: boolean }>();
const emit = defineEmits<{ "update:menuOpen": [open: boolean] }>();

const drawer = useTemplateRef("drawer");
// The native dialog keeps focus inside, closes on Escape and returns focus afterwards.
const update = () => {
  if (props.menuOpen) drawer.value?.showModal();
  else drawer.value?.close();
};
onMounted(update);
watch(() => props.menuOpen, update, { flush: "post" });
const { t } = useI18n();
</script>

<template>
  <div class="min-h-dvh bg-canvas md:flex">
    <aside
      class="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-4 overflow-y-auto border-r border-hairline p-3 md:flex"
    >
      <p class="px-3 pt-2 text-lg font-medium text-ink">{{ title }}</p>
      <slot name="nav" />
    </aside>

    <header class="flex h-14 items-center gap-2 border-b border-hairline px-4 md:hidden">
      <Button
        variant="ghost"
        size="sm"
        class="-ml-2"
        aria-haspopup="dialog"
        @click="emit('update:menuOpen', true)"
      >
        {{ t("ui.menu") }}
      </Button>
      <p class="text-lg font-medium text-ink">{{ title }}</p>
    </header>
    <dialog
      ref="drawer"
      :aria-label="t('ui.appMenu', { title })"
      class="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-hairline bg-canvas p-3 text-ink backdrop:bg-black/50"
      @close="emit('update:menuOpen', false)"
      @click.self="emit('update:menuOpen', false)"
    >
      <div v-if="menuOpen" class="flex min-h-full flex-col gap-4">
        <Button
          variant="ghost"
          size="sm"
          class="self-start"
          @click="emit('update:menuOpen', false)"
        >
          {{ t("ui.close") }}
        </Button>
        <slot name="nav" />
      </div>
    </dialog>

    <main class="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
      <div class="mx-auto max-w-4xl"><slot /></div>
    </main>
  </div>
</template>
