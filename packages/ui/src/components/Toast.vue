<script setup lang="ts">
import { useToast } from "@nuxt/ui/composables";
import { watch } from "vue";

/** A short message after an action. The app's Toaster shows it. */
const props = defineProps<{ message: string; actionLabel?: string }>();
const emit = defineEmits<{ action: [] }>();

const toast = useToast();

watch(
  () => props.message,
  (message) => {
    if (!message) return;
    toast.add({
      title: message,
      actions: props.actionLabel
        ? [{ label: props.actionLabel, onClick: () => emit("action") }]
        : undefined,
      duration: 6000,
    });
  },
  { immediate: true },
);
</script>

<template></template>
