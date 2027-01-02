<script setup lang="ts">
import UProgress from "@nuxt/ui/components/Progress.vue";
import { computed } from "vue";

/** A bar for a value out of a maximum. The numbers are written next to it in text too. */
const props = defineProps<{ value: number; max: number; label: string; valueText?: string }>();

const safeMax = computed(() => Math.max(0, props.max));
const now = computed(() => Math.min(Math.max(0, props.value), safeMax.value));
// A progress bar needs a maximum above zero.
const max = computed(() => Math.max(1, safeMax.value));
const getValueLabel = () => props.label;
const getValueText = computed(() => {
  const text = props.valueText;
  return text === undefined ? undefined : () => text;
});
</script>

<template>
  <UProgress
    :model-value="now"
    :max="max"
    :get-value-label="getValueLabel"
    :get-value-text="getValueText"
  />
</template>
