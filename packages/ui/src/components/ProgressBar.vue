<script setup lang="ts">
import { computed } from "vue";

/** A bar for a value out of a maximum. The numbers are written next to it in text too. */
const props = defineProps<{ value: number; max: number; label: string; valueText?: string }>();

const safeMax = computed(() => Math.max(0, props.max));
const now = computed(() => Math.min(Math.max(0, props.value), safeMax.value));
const percent = computed(() => (safeMax.value > 0 ? (now.value / safeMax.value) * 100 : 0));
</script>

<template>
  <div
    role="progressbar"
    :aria-label="label"
    :aria-valuetext="valueText"
    aria-valuemin="0"
    :aria-valuemax="safeMax"
    :aria-valuenow="now"
    class="h-2 w-full overflow-hidden rounded-full bg-hairline"
  >
    <div class="h-full rounded-full bg-ink" :style="{ width: `${percent}%` }" />
  </div>
</template>
