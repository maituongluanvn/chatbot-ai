<script setup lang="ts">
import { useFormat, useI18n } from "@chatbot-ai/i18n";
import type { UserUsage } from "@chatbot-ai/shared";
import { ProgressBar } from "@chatbot-ai/ui/components";
import { computed } from "vue";
import { isGuest } from "../lib/auth";

const props = defineProps<{ usage: UserUsage }>();
const { t } = useI18n();
const format = useFormat();

/** An account's limit is for today; a guest's is for every message they ever sent. */
const total = computed(() =>
  isGuest.value
    ? {
        used: props.usage.guestMessagesUsed,
        max: props.usage.limits.guestMessages,
        label: t("usage.messagesGuest"),
      }
    : {
        used: props.usage.today.messages,
        max: props.usage.limits.dailyMessages,
        label: t("usage.messagesToday"),
      },
);
const atLimit = computed(() => total.value.used >= total.value.max);
const nextMidnightUtc = computed(() => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
});
const dailyResetText = computed(() =>
  t("usage.dailyReset", { time: format.time(nextMidnightUtc.value) }),
);
const resetText = computed(() =>
  isGuest.value ? t("usage.guestLimitReached") : dailyResetText.value,
);
const usedOf = (count: number, max: number) =>
  t("usage.usedOf", { count: format.number(count), max: format.number(max) });
const messages = (count: number) => t("usage.modelMessages", { count }, { plural: count });
const modelAtLimit = (messages: number, limit: number) => messages >= limit;
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-2">
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 class="text-sm font-medium text-highlighted">{{ total.label }}</h3>
        <p class="text-sm tabular-nums text-toned">{{ usedOf(total.used, total.max) }}</p>
      </div>
      <ProgressBar
        :value="total.used"
        :max="total.max"
        :label="total.label"
        :value-text="usedOf(total.used, total.max)"
      />
      <p v-if="atLimit" role="status" class="text-sm text-highlighted">{{ resetText }}</p>
    </div>
    <div>
      <h3 class="mb-1 text-sm font-medium text-highlighted">{{ t("usage.modelsToday") }}</h3>
      <ul v-if="usage.modelsToday.length > 0" class="text-sm">
        <li
          v-for="model in usage.modelsToday"
          :key="model.id"
          class="border-t border-default py-2"
        >
          <div class="flex items-baseline justify-between gap-3">
            <span class="text-default wrap-anywhere">{{ model.label }}</span>
            <span class="shrink-0 tabular-nums text-toned">
              {{
                model.limit === null
                  ? messages(model.messages)
                  : usedOf(model.messages, model.limit)
              }}
            </span>
          </div>
          <template v-if="model.limit !== null">
            <ProgressBar
              class="mt-1"
              :value="model.messages"
              :max="model.limit"
              :label="t('usage.modelLimit', { model: model.label })"
              :value-text="usedOf(model.messages, model.limit)"
            />
            <p
              v-if="modelAtLimit(model.messages, model.limit)"
              role="status"
              class="mt-1 text-highlighted"
            >
              {{ dailyResetText }}
            </p>
          </template>
        </li>
      </ul>
      <p v-else class="text-sm text-toned">{{ t("usage.noModels") }}</p>
    </div>
  </div>
</template>
