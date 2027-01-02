<script setup lang="ts">
import { USAGE_RANGES, type UsageGroup, type UsageReport } from "@chatbot-ai/shared/admin";
import { ErrorNotice, PageHeader, Select } from "@chatbot-ai/ui/components";
import UEmpty from "@nuxt/ui/components/Empty.vue";
import { computed, ref, watch } from "vue";
import DayChart from "../components/DayChart.vue";
import UsageBars from "../components/UsageBars.vue";
import { fetchUsage, messageOf } from "../lib/api";
import { number, plural, shortDay, usd } from "../lib/format";
import { may } from "../lib/session";

const report = ref<UsageReport | null>(null);
const error = ref<string | null>(null);
const isLoading = ref(false);
const range = ref("30");
const ranges = USAGE_RANGES.map((days) => ({ value: String(days), label: `Last ${days} days` }));

let latest = 0;
async function load() {
  const request = ++latest;
  isLoading.value = true;
  error.value = null;
  try {
    const next = await fetchUsage(Number(range.value));
    if (request === latest) report.value = next;
  } catch (cause) {
    if (request === latest) error.value = messageOf(cause);
  } finally {
    if (request === latest) isLoading.value = false;
  }
}
watch(range, load, { immediate: true });

const seriesOf = (key: "costUsd" | "messages") =>
  (report.value?.days ?? []).map((row) => ({ day: row.day, value: row[key] }));

const total = (key: "costUsd" | "messages" | "tokens" | "failures") =>
  (report.value?.days ?? []).reduce((sum, row) => sum + row[key], 0);

const users = computed<UsageGroup[]>(() => {
  if (!report.value) return [];
  const { users: top, otherUsers } = report.value;
  if (otherUsers.count === 0) return top;
  const { count, ...sums } = otherUsers;
  return [...top, { id: "others", label: plural(count, "other user"), ...sums }];
});

const isEmpty = computed(
  () => report.value !== null && report.value.models.length === 0 && !isLoading.value,
);

const LINK =
  "w-fit cursor-pointer rounded-sm text-sm font-medium text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
const cell = "py-2 pr-4 text-right last:pr-0";
</script>

<template>
  <PageHeader title="Usage" description="Costs are estimates from the prices of the models.">
    <label class="w-44">
      <span class="sr-only">Time range</span>
      <Select v-model="range" :options="ranges" />
    </label>
  </PageHeader>

  <ErrorNotice v-if="error" :message="error" can-retry class="mb-4" @retry="load" />
  <p v-if="isLoading && !report" role="status" class="text-toned">Loading...</p>

  <div v-if="report" class="space-y-8" :aria-busy="isLoading">
    <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div class="rounded-lg border border-default p-4">
        <dt class="text-sm text-toned">Today</dt>
        <dd class="text-lg font-semibold text-highlighted tabular-nums">
          {{ usd(report.today.costUsd) }}
        </dd>
        <dd class="text-sm text-toned">of {{ usd(report.today.limitUsd) }} allowed</dd>
      </div>
      <div class="rounded-lg border border-default p-4">
        <dt class="text-sm text-toned">Cost</dt>
        <dd class="text-lg font-semibold text-highlighted tabular-nums">
          {{ usd(total("costUsd")) }}
        </dd>
        <dd class="text-sm text-toned">estimated</dd>
      </div>
      <div class="rounded-lg border border-default p-4">
        <dt class="text-sm text-toned">Messages</dt>
        <dd class="text-lg font-semibold text-highlighted tabular-nums">
          {{ number(total("messages")) }}
        </dd>
        <dd class="text-sm text-toned">{{ plural(total("failures"), "failure") }}</dd>
      </div>
      <div class="rounded-lg border border-default p-4">
        <dt class="text-sm text-toned">Tokens</dt>
        <dd class="text-lg font-semibold text-highlighted tabular-nums">
          {{ number(total("tokens")) }}
        </dd>
      </div>
    </dl>

    <UEmpty v-if="isEmpty" icon="i-lucide-chart-column" title="No messages in this time" />
    <template v-else>
      <div class="grid gap-8 *:min-w-0 md:grid-cols-2">
        <DayChart title="Cost" :days="seriesOf('costUsd')" :format="usd" />
        <DayChart
          title="Messages"
          :days="seriesOf('messages')"
          :format="(value) => plural(value, 'message')"
        />
        <UsageBars title="By model" :groups="report.models" />
        <UsageBars v-if="may('users.view')" title="By user" :groups="users" />
      </div>
      <details>
        <summary :class="LINK">Show every day as a table</summary>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full text-left text-sm text-default">
            <thead class="text-toned">
              <tr class="border-b border-default">
                <th scope="col" class="py-2 pr-4 font-normal">Day (UTC)</th>
                <th scope="col" :class="[cell, 'font-normal']">Cost</th>
                <th scope="col" :class="[cell, 'font-normal']">Messages</th>
                <th scope="col" :class="[cell, 'font-normal']">Failures</th>
                <th scope="col" :class="[cell, 'font-normal']">Tokens</th>
              </tr>
            </thead>
            <tbody class="tabular-nums">
              <tr
                v-for="row in report.days.toReversed()"
                :key="row.day"
                class="border-t border-default"
              >
                <th scope="row" class="py-2 pr-4 font-normal">{{ shortDay(row.day) }}</th>
                <td :class="cell">{{ usd(row.costUsd) }}</td>
                <td :class="cell">{{ number(row.messages) }}</td>
                <td :class="cell">{{ number(row.failures) }}</td>
                <td :class="cell">{{ number(row.tokens) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>
  </div>
</template>
