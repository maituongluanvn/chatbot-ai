<script setup lang="ts">
import { useFormat, useI18n } from "@chatbot-ai/i18n";
import type { UserUsage } from "@chatbot-ai/shared";
import { LoadState } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { fetchUsage } from "../lib/api";

const { t } = useI18n();
const format = useFormat();

const usage = ref<UserUsage | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");

async function load() {
  status.value = "loading";
  try {
    usage.value = await fetchUsage();
    status.value = "ready";
  } catch {
    status.value = "error";
  }
}
onMounted(load);

const days = computed(() => usage.value?.days.toReversed() ?? []);
const months = computed(() => usage.value?.months.toReversed() ?? []);
const cell = "py-2 pr-4 text-right last:pr-0";
</script>

<template>
  <section aria-labelledby="usage-heading">
    <h2 id="usage-heading" class="mb-1 font-medium">{{ t("usage.title") }}</h2>
    <p class="mb-3 text-ink-muted">{{ t("usage.help") }}</p>
    <LoadState :status="status" :error="t('usage.loadFailed')" @retry="load">
      <div v-if="usage" class="space-y-6">
        <dl class="grid gap-4 sm:grid-cols-2">
          <div class="rounded-card border border-hairline p-4">
            <dt class="text-sm text-ink-muted">{{ t("usage.today") }}</dt>
            <dd class="text-lg font-medium text-ink">{{ format.usd(usage.today.costUsd) }}</dd>
            <dd class="text-sm text-ink-muted">
              {{
                t("usage.messagesOf", {
                  count: format.number(usage.today.messages),
                  max: format.number(usage.limits.dailyMessages),
                })
              }}
            </dd>
            <dd class="text-sm text-ink-muted">
              {{
                t("usage.tokensOf", {
                  count: format.number(usage.today.tokens),
                  max: format.number(usage.limits.dailyTokens),
                })
              }}
            </dd>
          </div>
          <div class="rounded-card border border-hairline p-4">
            <dt class="text-sm text-ink-muted">{{ t("usage.thisMonth") }}</dt>
            <dd class="text-lg font-medium text-ink">{{ format.usd(usage.month.costUsd) }}</dd>
            <dd class="text-sm text-ink-muted">
              {{ t("usage.messages", { count: format.number(usage.month.messages) }) }}
            </dd>
            <dd class="text-sm text-ink-muted">
              {{ t("usage.tokens", { count: format.number(usage.month.tokens) }) }}
            </dd>
          </div>
        </dl>

        <div>
          <h3 class="mb-2 text-sm font-medium text-ink">{{ t("usage.byModel") }}</h3>
          <p v-if="usage.models.length === 0" class="text-sm text-ink-muted">{{ t("usage.none") }}</p>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-left text-sm text-ink">
              <thead class="text-ink-muted">
                <tr>
                  <th scope="col" class="py-2 pr-4 font-normal">{{ t("usage.model") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.messagesColumn") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.tokensColumn") }}</th>
                  <th scope="col" :class="[cell, 'font-normal']">{{ t("usage.cost") }}</th>
                </tr>
              </thead>
              <tbody class="tabular-nums">
                <tr v-for="model in usage.models" :key="model.id" class="border-t border-hairline">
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
          <summary
            class="w-fit cursor-pointer text-sm text-link focus-visible:outline-2 focus-visible:outline-focus"
          >
            {{ list === "days" ? t("usage.everyDay") : t("usage.everyMonth") }}
          </summary>
          <div class="mt-3 overflow-x-auto">
            <table class="w-full text-left text-sm text-ink">
              <thead class="text-ink-muted">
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
                  <tr v-for="row in days" :key="row.day" class="border-t border-hairline">
                    <th scope="row" class="py-2 pr-4 font-normal">{{ format.day(row.day) }}</th>
                    <td :class="cell">{{ format.number(row.messages) }}</td>
                    <td :class="cell">{{ format.number(row.tokens) }}</td>
                    <td :class="cell">{{ format.usd(row.costUsd) }}</td>
                  </tr>
                </template>
                <template v-else>
                  <tr v-for="row in months" :key="row.month" class="border-t border-hairline">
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
