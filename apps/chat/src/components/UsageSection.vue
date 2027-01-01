<script setup lang="ts">
import { useFormat, useI18n } from "@chatbot-ai/i18n";
import { LoadState } from "@chatbot-ai/ui/components";
import { computed, onMounted } from "vue";
import { useUsage } from "../lib/use-usage";
import UsageLimits from "./UsageLimits.vue";

const { t } = useI18n();
const format = useFormat();
const { usage, status, load } = useUsage();

onMounted(load);

const days = computed(() => usage.value?.days.toReversed() ?? []);
const months = computed(() => usage.value?.months.toReversed() ?? []);
const cell = "py-2 pr-4 text-right last:pr-0";
const LINK =
  "w-fit cursor-pointer rounded-sm text-sm font-medium text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
</script>

<template>
  <section aria-labelledby="usage-heading">
    <h2 id="usage-heading" class="mb-1 font-semibold text-highlighted">{{ t("usage.title") }}</h2>
    <p class="mb-3 text-toned">{{ t("usage.help") }}</p>
    <LoadState :status="status" :error="t('usage.loadFailed')" @retry="load">
      <div v-if="usage" class="space-y-6">
        <UsageLimits :usage="usage" />
        <dl class="grid gap-4 sm:grid-cols-2">
          <div class="rounded-lg border border-default p-4">
            <dt class="text-sm text-toned">{{ t("usage.today") }}</dt>
            <dd class="text-lg font-semibold text-highlighted">{{ format.usd(usage.today.costUsd) }}</dd>
            <dd class="text-sm text-toned">
              {{
                t("usage.tokensOf", {
                  count: format.number(usage.today.tokens),
                  max: format.number(usage.limits.dailyTokens),
                })
              }}
            </dd>
          </div>
          <div class="rounded-lg border border-default p-4">
            <dt class="text-sm text-toned">{{ t("usage.thisMonth") }}</dt>
            <dd class="text-lg font-semibold text-highlighted">{{ format.usd(usage.month.costUsd) }}</dd>
            <dd class="text-sm text-toned">
              {{ t("usage.messages", { count: format.number(usage.month.messages) }) }}
            </dd>
            <dd class="text-sm text-toned">
              {{ t("usage.tokens", { count: format.number(usage.month.tokens) }) }}
            </dd>
          </div>
        </dl>

        <div>
          <h3 class="mb-2 text-sm font-medium text-highlighted">{{ t("usage.byModel") }}</h3>
          <p v-if="usage.models.length === 0" class="text-sm text-toned">{{ t("usage.none") }}</p>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-left text-sm text-default">
              <thead class="text-toned">
                <tr>
                  <th scope="col" class="py-2 pr-4 font-normal">{{ t("usage.model") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.messagesColumn") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.tokensColumn") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.cost") }}</th>
                </tr>
              </thead>
              <tbody class="tabular-nums">
                <tr v-for="model in usage.models" :key="model.id" class="border-t border-default">
                  <th scope="row" class="py-2 pr-4 font-normal wrap-anywhere">{{ model.label }}</th>
                  <td :class="cell">{{ format.number(model.messages) }}</td>
                  <td :class="cell">{{ format.number(model.tokens) }}</td>
                  <td :class="cell">{{ format.usd(model.costUsd) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <details v-for="list in (['days', 'months'] as const)" :key="list">
          <summary :class="LINK">
            {{ list === "days" ? t("usage.everyDay") : t("usage.everyMonth") }}
          </summary>
          <div class="mt-3 overflow-x-auto">
            <table class="w-full text-left text-sm text-default">
              <thead class="text-toned">
                <tr>
                  <th scope="col" class="py-2 pr-4 font-normal">
                    {{ list === "days" ? t("usage.day") : t("usage.month") }}
                  </th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.messagesColumn") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.tokensColumn") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.cost") }}</th>
                </tr>
              </thead>
              <tbody class="tabular-nums">
                <template v-if="list === 'days'">
                  <tr v-for="row in days" :key="row.day" class="border-t border-default">
                    <th scope="row" class="py-2 pr-4 font-normal">{{ format.day(row.day) }}</th>
                    <td :class="cell">{{ format.number(row.messages) }}</td>
                    <td :class="cell">{{ format.number(row.tokens) }}</td>
                    <td :class="cell">{{ format.usd(row.costUsd) }}</td>
                  </tr>
                </template>
                <template v-else>
                  <tr v-for="row in months" :key="row.month" class="border-t border-default">
                    <th scope="row" class="py-2 pr-4 font-normal">{{ format.month(row.month) }}</th>
                    <td :class="cell">{{ format.number(row.messages) }}</td>
                    <td :class="cell">{{ format.number(row.tokens) }}</td>
                    <td :class="cell">{{ format.usd(row.costUsd) }}</td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </LoadState>
  </section>
</template>
