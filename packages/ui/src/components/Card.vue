<script setup lang="ts">
export interface CardProps {
  class?: string;
}

const props = defineProps<CardProps>();
</script>

<template>
  <div
    :class="[
      'rounded-card border bg-surface border-hairline',
      props.class,
    ]"
  >
    <slot />
  </div>
</template>
