<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import ErrorNotice from "./ErrorNotice.vue";

/** The loading, error and empty states of a page. The slot is shown once there is something. */
defineProps<{ status: "loading" | "ready" | "error"; error?: string | null; empty?: string }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <p v-if="status === 'loading'" role="status" class="text-ink-muted">{{ t("ui.loading") }}</p>
  <ErrorNotice
    v-else-if="status === 'error'"
    :message="error || t('ui.failed')"
    can-retry
    @retry="emit('retry')"
  />
  <p v-else-if="empty" class="text-ink-muted">{{ empty }}</p>
  <slot v-else />
</template>
