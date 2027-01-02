<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import UButton from "@nuxt/ui/components/Button.vue";
import USlideover from "@nuxt/ui/components/Slideover.vue";

/** Navigation at the side on a wide screen, and in a drawer on a narrow one. */
defineProps<{ title: string; menuOpen: boolean }>();
const emit = defineEmits<{ "update:menuOpen": [open: boolean] }>();

const { t } = useI18n();
</script>

<template>
  <div class="min-h-dvh bg-default md:flex">
    <aside
      class="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-4 overflow-y-auto border-e border-default p-3 md:flex"
    >
      <p class="px-3 pt-2 text-lg font-semibold text-highlighted">{{ title }}</p>
      <slot name="nav" />
    </aside>

    <header class="flex h-14 items-center gap-2 border-b border-default px-4 md:hidden">
      <UButton
        icon="i-lucide-menu"
        color="neutral"
        variant="ghost"
        size="sm"
        class="-ms-2"
        :aria-label="t('ui.menu')"
        aria-haspopup="dialog"
        @click="emit('update:menuOpen', true)"
      />
      <p class="text-lg font-semibold text-highlighted">{{ title }}</p>
    </header>

    <USlideover
      :open="menuOpen"
      :title="t('ui.appMenu', { title })"
      side="left"
      @update:open="emit('update:menuOpen', $event)"
    >
      <template #body>
        <div class="flex h-full flex-col gap-3"><slot name="nav" /></div>
      </template>
    </USlideover>

    <main class="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
      <div class="mx-auto max-w-4xl"><slot /></div>
    </main>
  </div>
</template>
