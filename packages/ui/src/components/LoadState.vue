<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import USkeleton from "@nuxt/ui/components/Skeleton.vue";
import ErrorNotice from "./ErrorNotice.vue";

/** The loading, error and empty states of a page. The slot is shown once there is something. */
defineProps<{ status: "loading" | "ready" | "error"; error?: string | null; empty?: string }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <USkeleton
    v-if="status === 'loading'"
    role="status"
    :aria-label="t('ui.loading')"
    class="h-5 w-full"
  >
    <span class="sr-only">{{ t("ui.loading") }}</span>
  </USkeleton>
  <ErrorNotice
    v-else-if="status === 'error'"
    :message="error || t('ui.failed')"
    can-retry
    @retry="emit('retry')"
  />
  <p v-else-if="empty" class="text-toned">{{ empty }}</p>
  <slot v-else />
</template>
