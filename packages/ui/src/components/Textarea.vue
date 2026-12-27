<script setup lang="ts">
defineProps<{
  modelValue: string;
  disabled?: boolean;
  /** Without a frame, for a box that has its own. */
  bare?: boolean;
}>();
defineEmits<{ "update:modelValue": [value: string] }>();
</script>

<template>
  <textarea
    :value="modelValue"
    :disabled="disabled"
    :class="[
      'block w-full px-3 py-2 text-base text-ink',
      bare
        ? 'bg-transparent outline-none'
        : 'rounded-control border border-control bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      disabled && 'opacity-50 cursor-not-allowed',
    ]"
    @input="$emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
</template>
