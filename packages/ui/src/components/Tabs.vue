<script setup lang="ts">
import { useTemplateRef } from "vue";

export interface Tab {
  value: string;
  label: string;
}

/** A row of tabs. The panel with id `${idPrefix}-${value}` belongs to each. */
const props = defineProps<{ modelValue: string; tabs: Tab[]; label: string; idPrefix: string }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const list = useTemplateRef<HTMLElement>("list");

/** Arrow keys move between tabs, as screen reader users expect. */
const move = (event: KeyboardEvent) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const index = props.tabs.findIndex(({ value }) => value === props.modelValue);
  const next = props.tabs[(index + step + props.tabs.length) % props.tabs.length];
  if (!next) return;
  emit("update:modelValue", next.value);
  list.value?.querySelector<HTMLElement>(`#${props.idPrefix}-tab-${next.value}`)?.focus();
};
</script>

<template>
  <div ref="list" role="tablist" :aria-label="label" class="flex gap-1 border-b border-default" @keydown="move">
    <button
      v-for="tab in tabs"
      :id="`${idPrefix}-tab-${tab.value}`"
      :key="tab.value"
      type="button"
      role="tab"
      :aria-selected="tab.value === modelValue"
      :aria-controls="`${idPrefix}-${tab.value}`"
      :tabindex="tab.value === modelValue ? 0 : -1"
      :class="[
        '-mb-px border-b-2 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400',
        tab.value === modelValue
          ? 'border-primary font-medium text-highlighted'
          : 'border-transparent text-toned hover:text-default',
      ]"
      @click="emit('update:modelValue', tab.value)"
    >
      {{ tab.label }}
    </button>
  </div>
</template>
