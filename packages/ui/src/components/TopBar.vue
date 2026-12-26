<script setup lang="ts">
export interface TopBarProps {
  title?: string;
}

defineProps<TopBarProps>();
</script>

<template>
  <div class="bg-surface border-b border-border px-4 py-3">
    <h1 class="text-lg font-semibold text-ink">{{ title }}</h1>
  </div>
</template>
