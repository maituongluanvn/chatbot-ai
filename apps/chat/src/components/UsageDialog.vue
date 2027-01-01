<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Button, Dialog, LoadState } from "@chatbot-ai/ui/components";
import { watch } from "vue";
import { useUsage } from "../lib/use-usage";
import UsageLimits from "./UsageLimits.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const { usage, status, load } = useUsage();

watch(
  () => props.open,
  (open) => {
    if (open) void load();
  },
);
</script>

<template>
  <Dialog :open="open" :title="t('usage.title')" close-on-backdrop @close="emit('close')">
    <LoadState :status="status" :error="t('usage.loadFailed')" @retry="load">
      <UsageLimits v-if="usage" :usage="usage" />
    </LoadState>
    <div class="mt-4 flex justify-end">
      <Button type="button" variant="ghost" size="sm" @click="emit('close')">
        {{ t("ui.close") }}
      </Button>
    </div>
  </Dialog>
</template>
