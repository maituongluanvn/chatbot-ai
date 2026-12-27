<script setup lang="ts">
import { Dialog } from "@chatbot-ai/ui/components";

defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
const shortcuts = [
  { keys: `${mod} K`, action: "Search chats" },
  { keys: `${mod} Shift O`, action: "New chat" },
  { keys: "Shift Esc", action: "Go to the message box" },
  { keys: "Enter", action: "Send" },
  { keys: "Shift Enter", action: "New line" },
];
</script>

<template>
  <Dialog title="Keyboard shortcuts" :open="open" close-on-backdrop @close="emit('close')">
    <dl class="space-y-2 text-sm">
      <div v-for="{ keys, action } in shortcuts" :key="keys" class="flex justify-between gap-4">
        <dt class="text-ink">{{ action }}</dt>
        <dd class="text-ink-muted">{{ keys }}</dd>
      </div>
    </dl>
  </Dialog>
</template>
