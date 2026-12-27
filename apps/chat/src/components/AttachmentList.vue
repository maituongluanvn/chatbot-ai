<script setup lang="ts">
import type { Attachment } from "../lib/use-attachments";

defineProps<{ attachments: Attachment[] }>();
const emit = defineEmits<{ remove: [item: Attachment]; retry: [item: Attachment] }>();

const describe = ({ status, progress, error }: Attachment): string => {
  if (status === "failed") return error;
  if (status === "ready") return "Attached";
  return progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : "Reading the file...";
};

const ACTION =
  "shrink-0 rounded-lg px-2 py-1 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus";
</script>

<template>
  <ul v-if="attachments.length > 0" aria-label="Attached files" class="mb-2 space-y-1 text-sm">
    <li
      v-for="item in attachments"
      :key="item.key"
      class="flex items-center gap-3 rounded-lg border border-hairline bg-surface p-2"
    >
      <img v-if="item.preview" :src="item.preview" alt="" class="size-10 rounded-lg object-cover" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-ink">{{ item.name }}</p>
        <p role="status" :class="item.status === 'failed' ? 'text-danger' : 'text-ink-muted'">
          {{ describe(item) }}
        </p>
      </div>
      <button
        v-if="item.status === 'failed'"
        type="button"
        :class="ACTION"
        :aria-label="`Try again: ${item.name}`"
        @click="emit('retry', item)"
      >
        Try again
      </button>
      <button
        type="button"
        :class="ACTION"
        :aria-label="`Remove ${item.name}`"
        @click="emit('remove', item)"
      >
        Remove
      </button>
    </li>
  </ul>
</template>
