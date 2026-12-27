<script setup lang="ts">
import ErrorNotice from "./ErrorNotice.vue";

/** The loading, error and empty states of a page. The slot is shown once there is something. */
defineProps<{ status: "loading" | "ready" | "error"; error?: string | null; empty?: string }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <p v-if="status === 'loading'" role="status" class="text-ink-muted">Loading...</p>
  <ErrorNotice
    v-else-if="status === 'error'"
    :message="error || 'Something went wrong.'"
    can-retry
    @retry="emit('retry')"
  />
  <p v-else-if="empty" class="text-ink-muted">{{ empty }}</p>
  <slot v-else />
</template>
