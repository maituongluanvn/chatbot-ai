<script setup lang="ts">
import { Button, Card, ErrorNotice } from "@chatbot-ai/ui/components";

/** One group of settings, with one Save button for all of its fields. */
defineProps<{
  title: string;
  changed: boolean;
  saving: boolean;
  readonly: boolean;
  error?: string;
}>();
const emit = defineEmits<{ save: [] }>();
</script>

<template>
  <Card>
    <form :aria-label="title" class="space-y-4" @submit.prevent="emit('save')">
      <h2 class="font-semibold text-highlighted">{{ title }}</h2>
      <fieldset class="space-y-4" :disabled="readonly"><slot /></fieldset>
      <ErrorNotice v-if="error" :message="error" />
      <div v-if="!readonly" class="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" :disabled="saving || !changed">Save</Button>
        <p v-if="changed" class="text-sm text-toned">Not saved yet</p>
      </div>
    </form>
  </Card>
</template>
