<script setup lang="ts">
import { useFormat, useI18n, useText } from "@chatbot-ai/i18n";
import UButton from "@nuxt/ui/components/Button.vue";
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
</script>

<template>
  <ul v-if="attachments.length > 0" :aria-label="t('files.attached')" class="mb-2 space-y-1 text-sm">
    <li
      v-for="item in attachments"
      :key="item.key"
      class="flex items-center gap-3 rounded-lg border border-default bg-default p-2"
    >
      <img v-if="item.preview" :src="item.preview" alt="" class="size-10 rounded-md object-cover" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-highlighted">{{ item.name }}</p>
        <p
          role="status"
          :class="item.status === 'failed' ? 'text-error-700 dark:text-error-400' : 'text-toned'"
        >
          {{ describe(item) }}
        </p>
      </div>
      <UButton
        v-if="item.status === 'failed'"
        type="button"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="t('files.retryNamed', { name: item.name })"
        @click="emit('retry', item)"
      >
        {{ t("ui.tryAgain") }}
      </UButton>
      <UButton
        type="button"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="t('files.removeNamed', { name: item.name })"
        @click="emit('remove', item)"
      >
        {{ t("files.remove") }}
      </UButton>
    </li>
  </ul>
</template>
