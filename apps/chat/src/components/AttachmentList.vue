<script setup lang="ts">
import { useFormat, useI18n, useText } from "@chatbot-ai/i18n";
import type { Attachment } from "../lib/use-attachments";

const { t } = useI18n();
const say = useText();
const { percent } = useFormat();

defineProps<{ attachments: Attachment[] }>();
const emit = defineEmits<{ remove: [item: Attachment]; retry: [item: Attachment] }>();

const describe = ({ status, progress, error }: Attachment): string => {
  if (status === "failed") return error ? say(error) : "";
  if (status === "ready") return t("files.ready");
  return progress < 1 ? t("files.uploading", { percent: percent(progress) }) : t("files.reading");
};

const ACTION =
  "shrink-0 rounded-lg px-2 py-1 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus";
</script>

<template>
  <ul v-if="attachments.length > 0" :aria-label="t('files.attached')" class="mb-2 space-y-1 text-sm">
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
        :aria-label="t('files.retryNamed', { name: item.name })"
        @click="emit('retry', item)"
      >
        {{ t("ui.tryAgain") }}
      </button>
      <button
        type="button"
        :class="ACTION"
        :aria-label="t('files.removeNamed', { name: item.name })"
        @click="emit('remove', item)"
      >
        {{ t("files.remove") }}
      </button>
    </li>
  </ul>
</template>
