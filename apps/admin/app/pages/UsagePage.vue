<script setup lang="ts">
import { USAGE_RANGES, type UsageGroup, type UsageReport } from "@chatbot-ai/shared/admin";
import { Button, Select } from "@chatbot-ai/ui/components";
import { computed, ref, watch } from "vue";
import DayChart from "../components/DayChart.vue";
import UsageBars from "../components/UsageBars.vue";
import { fetchUsage, messageOf } from "../lib/api";
import { number, plural, shortDay, usd } from "../lib/format";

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
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-4">
    <h2 class="text-lg font-semibold text-ink">Usage</h2>
    <label class="w-44">
      <span class="sr-only">Time range</span>
      <Select v-model="range" :options="ranges" />
    </label>
  </div>

  <div v-if="error" role="alert" class="mb-4 rounded-card border border-danger p-4">
    <p class="text-danger">{{ error }}</p>
    <Button variant="secondary" size="sm" class="mt-3" @click="load">Try again</Button>
  </div>
  <p v-if="isLoading && !report" role="status" class="text-ink-muted">Loading...</p>

  <div v-if="report" class="space-y-8" :aria-busy="isLoading">
    <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div>
        <dt class="text-sm text-ink-muted">Today</dt>
        <dd class="text-lg font-semibold text-ink">{{ usd(report.today.costUsd) }}</dd>
        <dd class="text-sm text-ink-muted">of {{ usd(report.today.limitUsd) }} allowed</dd>
      </div>
      <div>
        <dt class="text-sm text-ink-muted">Cost</dt>
        <dd class="text-lg font-semibold text-ink">{{ usd(total("costUsd")) }}</dd>
        <dd class="text-sm text-ink-muted">estimated</dd>
      </div>
      <div>
        <dt class="text-sm text-ink-muted">Messages</dt>
        <dd class="text-lg font-semibold text-ink">{{ number(total("messages")) }}</dd>
        <dd class="text-sm text-ink-muted">{{ plural(total("failures"), "failure") }}</dd>
      </div>
      <div>
        <dt class="text-sm text-ink-muted">Tokens</dt>
        <dd class="text-lg font-semibold text-ink">{{ number(total("tokens")) }}</dd>
      </div>
    </dl>

    <p v-if="isEmpty" class="text-ink-muted">No messages in this time</p>
    <template v-else>
      <div class="grid gap-8 md:grid-cols-2">
        <DayChart title="Cost" :days="seriesOf('costUsd')" :format="usd" />
        <DayChart
          title="Messages"
          :days="seriesOf('messages')"
          :format="(value) => plural(value, 'message')"
        />
        <UsageBars title="By model" :groups="report.models" />
        <UsageBars title="By user" :groups="users" />
      </div>
      <details>
        <summary
          class="w-fit cursor-pointer text-sm text-link focus-visible:outline-2 focus-visible:outline-focus"
        >
          Show every day as a table
        </summary>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full text-left text-sm text-ink">
            <thead class="text-ink-muted">
              <tr>
                <th scope="col" class="py-2 pr-4 font-normal">Day (UTC)</th>
                <th scope="col" class="py-2 pr-4 text-right font-normal">Cost</th>
                <th scope="col" class="py-2 pr-4 text-right font-normal">Messages</th>
                <th scope="col" class="py-2 pr-4 text-right font-normal">Failures</th>
                <th scope="col" class="py-2 text-right font-normal">Tokens</th>
              </tr>
            </thead>
            <tbody class="tabular-nums">
              <tr
                v-for="row in report.days.toReversed()"
                :key="row.day"
                class="border-t border-hairline"
              >
                <th scope="row" class="py-2 pr-4 font-normal">{{ shortDay(row.day) }}</th>
                <td class="py-2 pr-4 text-right">{{ usd(row.costUsd) }}</td>
                <td class="py-2 pr-4 text-right">{{ number(row.messages) }}</td>
                <td class="py-2 pr-4 text-right">{{ number(row.failures) }}</td>
                <td class="py-2 text-right">{{ number(row.tokens) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>
  </div>
</template>
