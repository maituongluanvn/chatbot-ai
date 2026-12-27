<script setup lang="ts">
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

defineProps<{ modelValue: string; options: SelectOption[]; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const change = (event: Event) => {
  emit("update:modelValue", (event.target as HTMLSelectElement).value);
};
</script>

<template>
  <select
    :value="modelValue"
    :disabled="disabled"
    :class="[
      'w-full truncate rounded-control border border-control bg-raised px-3 py-2 text-base text-ink',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      disabled && 'opacity-50 cursor-not-allowed',
    ]"
    @change="change"
  >
    <option
      v-for="option in options"
      :key="option.value"
      :value="option.value"
      :disabled="option.disabled"
    >
      {{ option.label }}
    </option>
  </select>
</template>
