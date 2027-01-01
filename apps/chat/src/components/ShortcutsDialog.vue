<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Dialog } from "@chatbot-ai/ui/components";
import UKbd from "@nuxt/ui/components/Kbd.vue";

const { t } = useI18n();

defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
const shortcuts = [
  { keys: `${mod} K`, action: "shortcuts.search" },
  { keys: `${mod} Shift O`, action: "shortcuts.newChat" },
  { keys: "Shift Esc", action: "shortcuts.focus" },
  { keys: "Enter", action: "shortcuts.send" },
  { keys: "Shift Enter", action: "shortcuts.newLine" },
];
</script>

<template>
  <Dialog :title="t('sidebar.shortcuts')" :open="open" @close="emit('close')">
    <dl class="space-y-2 text-sm">
      <div v-for="{ keys, action } in shortcuts" :key="keys" class="flex items-center justify-between gap-4">
        <dt class="text-default">{{ t(action) }}</dt>
        <dd><UKbd>{{ keys }}</UKbd></dd>
      </div>
    </dl>
  </Dialog>
</template>
