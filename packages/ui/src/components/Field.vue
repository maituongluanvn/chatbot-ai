<script setup lang="ts">
defineProps<{ label: string; hint?: string }>();
</script>

<template>
  <label class="block">
    <span class="mb-1 block text-sm font-semibold text-ink">{{ label }}</span>
    <slot />
    <span v-if="hint" class="mt-1 block text-sm text-ink-muted">{{ hint }}</span>
  </label>
</template>
