<script setup lang="ts">
import type { UsageGroup } from "@chatbot-ai/shared/admin";
import { computed } from "vue";
import { number, plural, usd } from "../lib/format";

const props = defineProps<{ title: string; groups: UsageGroup[] }>();

// Free models have no cost, so their bars show the tokens instead.
const hasCost = computed(() => props.groups.some(({ costUsd }) => costUsd > 0));
const sizeOf = ({ costUsd, tokens }: UsageGroup) => (hasCost.value ? costUsd : tokens);
const max = computed(() => Math.max(...props.groups.map(sizeOf), 0));
</script>

<template>
  <section>
    <h3 class="text-sm font-semibold text-ink">{{ title }}</h3>
    <ul class="mt-3 space-y-3">
      <li v-for="group in groups" :key="group.id" class="text-sm">
        <div class="flex justify-between gap-4">
          <span class="min-w-0 truncate text-ink" :title="group.label">{{ group.label }}</span>
          <span class="shrink-0 text-ink">{{ usd(group.costUsd) }}</span>
        </div>
        <div class="my-1 h-1.5">
          <div
            class="h-full rounded-r-sm bg-ink-muted"
            :style="{ width: max === 0 ? '0' : `${(sizeOf(group) / max) * 100}%` }"
          />
        </div>
        <p class="text-ink-muted">
          {{ plural(group.messages, "message") }}, {{ number(group.tokens) }} tokens<template
            v-if="group.failures > 0"
            >, {{ plural(group.failures, "failure") }}</template
          >
        </p>
      </li>
    </ul>
  </section>
</template>
