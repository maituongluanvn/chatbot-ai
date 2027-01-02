<script setup lang="ts">
import { computed, ref } from "vue";
import { shortDay } from "../lib/format";

const props = defineProps<{
  title: string;
  days: { day: string; value: number }[];
  format: (value: number) => string;
}>();

const max = computed(() => Math.max(...props.days.map(({ value }) => value)));
const active = ref<number | null>(null);
const shown = computed(() => (active.value === null ? undefined : props.days[active.value]));

const heightOf = (value: number) =>
  max.value === 0 || value === 0 ? "0" : `max(2px, ${(value / max.value) * 100}%)`;

const move = (step: number) => {
  const last = props.days.length - 1;
  active.value = Math.min(last, Math.max(0, (active.value ?? last) + step));
};
</script>

<template>
  <figure>
    <figcaption class="flex items-baseline justify-between gap-4 text-sm">
      <span class="font-medium text-highlighted">{{ title }}</span>
      <span class="text-toned">
        {{ shown ? `${shortDay(shown.day)}:` : "Highest:" }}
        <span :class="shown && 'font-medium text-highlighted'">{{ format(shown?.value ?? max) }}</span>
      </span>
    </figcaption>
    <!-- One stop for the keyboard. The arrow keys move between the days. -->
    <div
      role="slider"
      tabindex="0"
      :aria-label="`${title}, by day`"
      :aria-valuemin="0"
      :aria-valuemax="days.length - 1"
      :aria-valuenow="active ?? days.length - 1"
      :aria-valuetext="
        shown ? `${shortDay(shown.day)}: ${format(shown.value)}` : 'Use the arrow keys'
      "
      class="relative mt-3 flex h-32 items-stretch border-b border-default focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400"
      @keydown.left.prevent="move(-1)"
      @keydown.right.prevent="move(1)"
      @focus="active ??= days.length - 1"
      @blur="active = null"
      @pointerleave="active = null"
    >
      <div
        v-for="({ day, value }, index) in days"
        :key="day"
        class="flex flex-1 items-end px-px"
        @pointerenter="active = index"
      >
        <div
          class="mx-auto w-full max-w-6 rounded-t-sm"
          :class="
            active === index
              ? 'bg-primary-800 dark:bg-primary-300'
              : 'bg-primary-600 dark:bg-primary-500'
          "
          :style="{ height: heightOf(value) }"
        />
      </div>
    </div>
    <div class="mt-1 flex justify-between text-sm text-toned">
      <span>{{ shortDay(days[0].day) }}</span>
      <span>{{ shortDay(days[days.length - 1].day) }}</span>
    </div>
  </figure>
</template>
