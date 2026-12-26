<script setup lang="ts">
export interface InputProps {
  modelValue: string;
  placeholder?: string;
  disabled?: boolean;
  type?: string;
}

defineProps<InputProps>();
defineEmits<{
  "update:modelValue": [value: string];
}>();
</script>

<template>
  <input
    :value="modelValue"
    :type="type || 'text'"
    :placeholder="placeholder"
    :disabled="disabled"
    @input="$emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    :class="[
      'w-full px-3 py-2 border rounded-md',
      'bg-surface border-border text-ink placeholder:text-ink-muted',
      'focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2',
      disabled && 'opacity-50 cursor-not-allowed',
    ]"
  />
</template>
