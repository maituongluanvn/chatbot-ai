<script setup lang="ts">
import { type FileInfo, isImage } from "@chatbot-ai/shared";
import { fileUrl } from "../lib/api";

defineProps<{ files: FileInfo[] }>();

const sizeOf = (size: number): string =>
  size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / 1024 / 1024).toFixed(1)} MB`;
</script>

<template>
  <ul aria-label="Files" class="mb-2 flex max-w-[85%] flex-wrap justify-end gap-2 text-sm">
    <li v-for="file in files" :key="file.id" class="min-w-0">
      <a
        :href="fileUrl(file.id)"
        target="_blank"
        rel="noopener"
        class="block rounded-lg text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <img
          v-if="isImage(file.mime)"
          :src="fileUrl(file.id)"
          :alt="file.name"
          loading="lazy"
          class="h-40 max-w-full rounded-lg border border-hairline object-cover"
        />
        <span v-else class="block rounded-lg border border-hairline bg-surface px-3 py-2">
          <span class="block truncate">{{ file.name }}</span>
          <span class="text-ink-muted">{{ sizeOf(file.size) }}</span>
        </span>
      </a>
    </li>
  </ul>
</template>
