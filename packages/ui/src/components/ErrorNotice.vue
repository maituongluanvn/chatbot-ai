<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import Button from "./Button.vue";

defineProps<{ message: string; canRetry?: boolean }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <div role="alert" class="rounded-card border border-danger p-4">
    <p class="text-danger wrap-anywhere">{{ message }}</p>
    <Button v-if="canRetry" variant="secondary" size="sm" class="mt-3" @click="emit('retry')">
      {{ t("ui.tryAgain") }}
    </Button>
  </div>
</template>
