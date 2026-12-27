<script setup lang="ts">
export interface CardProps {
  class?: string;
}

const props = defineProps<CardProps>();
</script>

<template>
  <div
    :class="[
      'rounded-card border bg-raised border-hairline',
      props.class,
    ]"
  >
    <slot />
  </div>
</template>
