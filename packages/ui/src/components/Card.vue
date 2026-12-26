<script setup lang="ts">
export interface CardProps {
  class?: string;
}

defineProps<CardProps>();
</script>

<template>
  <div
    :class="[
      'rounded-lg border bg-surface border-border shadow-sm',
      props.class,
    ]"
  >
    <slot />
  </div>
</template>
