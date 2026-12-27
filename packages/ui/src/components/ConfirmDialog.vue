<script setup lang="ts">
import Button from "./Button.vue";
import Dialog from "./Dialog.vue";

/** Asks before something that cannot be undone. */
defineProps<{ open: boolean; title: string; confirmLabel: string; busy?: boolean }>();
const emit = defineEmits<{ close: []; confirm: [] }>();
</script>

<template>
  <Dialog :open="open" :title="title" @close="emit('close')">
    <form @submit.prevent="emit('confirm')">
      <div class="space-y-4 text-ink-muted"><slot /></div>
      <div class="mt-6 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" @click="emit('close')">Cancel</Button>
        <Button type="submit" :disabled="busy">{{ confirmLabel }}</Button>
      </div>
    </form>
  </Dialog>
</template>
