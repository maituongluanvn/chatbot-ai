<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <main class="mx-auto min-h-dvh max-w-2xl bg-canvas px-6 py-10 text-ink">
    <RouterLink to="/" class="text-sm text-link focus-visible:outline-2 focus-visible:outline-focus">
      Back to chat
    </RouterLink>
    <h1 class="mt-6 mb-6 text-[28px] font-semibold">{{ title }}</h1>
    <div class="space-y-6"><slot /></div>
  </main>
</template>
