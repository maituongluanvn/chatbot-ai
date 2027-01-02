<script setup lang="ts">
import { useFormat, useI18n } from "@chatbot-ai/i18n";
import { ProgressBar } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { isGuest } from "../lib/auth";
import { chatLimit, nextUtcMidnight } from "../lib/model-limit";
import { useModels } from "../lib/use-models";
import { useUsage } from "../lib/use-usage";
import UsageDialog from "./UsageDialog.vue";

/** The chat's own model, and the model of its agent while the chat has picked none. */
const props = defineProps<{ modelId: string | null; agentModelId: string | null }>();
const { t } = useI18n();
const format = useFormat();
const { usage, status, load } = useUsage();
const { models } = useModels();
// The bar stands next to the composer, so it fetches the numbers itself; refreshUsage()
// keeps them current after every answer.
onMounted(load);

const isUsageOpen = ref(false);

const limit = computed(() =>
  usage.value
    ? chatLimit(usage.value, {
        modelId: props.modelId,
        agentModelId: props.agentModelId,
        models: models.value,
        isGuest: isGuest.value,
      })
    : null,
);

/** The name above the bar: the model's own for a model limit, else what the limit counts. */
const label = computed(() => {
  const current = limit.value;
  if (!current) return "";
  if (current.kind === "model") return current.modelLabel ?? t("usage.messagesToday");
  return current.kind === "guest" ? t("usage.messagesGuest") : t("usage.messagesToday");
});

/** The bar's own name says what it counts, because the model's name alone would not. */
const barLabel = computed(() => {
  const current = limit.value;
  if (!current) return "";
  if (current.kind === "model" && current.modelLabel !== null) {
    return t("usage.modelLimit", { model: current.modelLabel });
  }
  return label.value;
});

const valueText = computed(() =>
  limit.value
    ? t("usage.usedOf", {
        count: format.number(limit.value.used),
        max: format.number(limit.value.max),
      })
    : "",
);

const resetText = computed(() =>
  limit.value?.kind === "guest"
    ? t("usage.guestLimitReached")
    : t("usage.dailyReset", { time: format.time(nextUtcMidnight()) }),
);

const OPENER =
  "w-full cursor-pointer rounded-sm px-1 py-0.5 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400";
</script>

<template>
  <div v-if="limit" class="mb-2">
    <button type="button" :class="OPENER" @click="isUsageOpen = true">
      <span class="sr-only">{{ t("usage.title") }}</span>
      <span class="flex items-baseline justify-between gap-2 text-xs">
        <span class="min-w-0 truncate text-toned">{{ label }}</span>
        <span class="shrink-0 tabular-nums text-toned">{{ valueText }}</span>
      </span>
      <ProgressBar
        class="mt-1"
        :value="limit.used"
        :max="limit.max"
        :label="barLabel"
        :value-text="valueText"
      />
    </button>
    <p v-if="limit.atLimit" role="status" class="mt-1 px-1 text-xs text-highlighted">
      {{ resetText }}
    </p>
    <UsageDialog :open="isUsageOpen" @close="isUsageOpen = false" />
  </div>
  <!-- Without the numbers there is still a way into the dialog, which retries the load. -->
  <div v-else-if="status === 'error'" class="mb-2">
    <button type="button" :class="[OPENER, 'text-xs text-toned']" @click="isUsageOpen = true">
      {{ t("usage.title") }}
    </button>
    <UsageDialog :open="isUsageOpen" @close="isUsageOpen = false" />
  </div>
</template>
