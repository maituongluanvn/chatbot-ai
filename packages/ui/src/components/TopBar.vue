<script setup lang="ts">
export interface TopBarProps {
  title?: string;
}

defineProps<TopBarProps>();
</script>

<template>
  <header class="flex min-h-14 items-center gap-2 border-b border-hairline bg-canvas px-4">
    <h1 class="mr-auto text-lg font-semibold text-ink">{{ title }}</h1>
    <slot />
  </header>
</template>
