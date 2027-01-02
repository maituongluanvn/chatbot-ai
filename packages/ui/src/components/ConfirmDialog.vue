<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { useId } from "vue";
import Button from "./Button.vue";
import Dialog from "./Dialog.vue";

/** Asks before something that cannot be undone. */
defineProps<{ open: boolean; title: string; confirmLabel: string; busy?: boolean }>();
const emit = defineEmits<{ close: []; confirm: [] }>();
const { t } = useI18n();
const formId = useId();
</script>

<template>
  <Dialog :open="open" :title="title" @close="emit('close')">
    <form :id="formId" class="space-y-4 text-toned" @submit.prevent="emit('confirm')">
      <slot />
    </form>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" @click="emit('close')">{{ t("ui.cancel") }}</Button>
        <Button type="submit" :form="formId" :disabled="busy">{{ confirmLabel }}</Button>
      </div>
    </template>
  </Dialog>
</template>
