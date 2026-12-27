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
      'w-full px-3 py-2 border rounded-control',
      'bg-raised border-control text-ink placeholder:text-ink-muted',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      disabled && 'opacity-50 cursor-not-allowed',
    ]"
  />
</template>
