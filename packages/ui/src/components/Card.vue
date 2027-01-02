<script setup lang="ts">
import UCard from "@nuxt/ui/components/Card.vue";

export interface CardProps {
  class?: string;
}

const props = defineProps<CardProps>();
</script>

<template>
  <UCard :class="props.class">
    <slot />
  </UCard>
</template>
