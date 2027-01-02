<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import UAlert from "@nuxt/ui/components/Alert.vue";
import Button from "./Button.vue";

defineProps<{ message: string; canRetry?: boolean }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <UAlert
    role="alert"
    color="error"
    variant="subtle"
    :title="message"
    class="wrap-anywhere text-highlighted!"
  >
    <template v-if="canRetry" #actions>
      <Button variant="secondary" size="sm" @click="emit('retry')">
        {{ t("ui.tryAgain") }}
      </Button>
    </template>
  </UAlert>
</template>
