<script setup lang="ts">
import type { UsageGroup } from "@chatbot-ai/shared/admin";
import { ProgressBar } from "@chatbot-ai/ui/components";
import { computed } from "vue";
import { number, plural, usd } from "../lib/format";

const props = defineProps<{ title: string; groups: UsageGroup[] }>();

// Free models have no cost, so their bars show the tokens instead.
const hasCost = computed(() => props.groups.some(({ costUsd }) => costUsd > 0));
const sizeOf = ({ costUsd, tokens }: UsageGroup) => (hasCost.value ? costUsd : tokens);
const max = computed(() => Math.max(...props.groups.map(sizeOf), 0));
const valueTextOf = (group: UsageGroup) =>
  hasCost.value ? usd(group.costUsd) : `${number(group.tokens)} tokens`;
</script>

<template>
  <section>
    <h2 class="text-sm font-medium text-highlighted">{{ title }}</h2>
    <ul class="mt-3 space-y-4">
      <li v-for="group in groups" :key="group.id" class="text-sm">
        <div class="flex items-baseline justify-between gap-4">
          <span class="min-w-0 truncate text-default" :title="group.label">{{ group.label }}</span>
          <span class="shrink-0 tabular-nums text-default">{{ usd(group.costUsd) }}</span>
        </div>
        <ProgressBar
          class="my-1.5"
          :value="sizeOf(group)"
          :max="max"
          :label="group.label"
          :value-text="valueTextOf(group)"
        />
        <p class="text-toned">
          {{ plural(group.messages, "message") }}, {{ number(group.tokens) }} tokens<template
            v-if="group.failures > 0"
            >, {{ plural(group.failures, "failure") }}</template
          >
        </p>
      </li>
    </ul>
  </section>
</template>
