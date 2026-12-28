<script setup lang="ts">
/** A short message after an action. The region is always there, so screen readers notice it. */
defineProps<{ message: string }>();
</script>

<template>
  <div
    role="status"
    class="pointer-events-none fixed inset-x-4 bottom-4 z-20 flex justify-center"
  >
    <p
      v-if="message"
      class="pointer-events-auto flex items-center gap-3 rounded-card border border-hairline bg-action px-4 py-2.5 text-sm text-on-action"
    >
      <span>{{ message }}</span>
      <slot />
    </p>
  </div>
</template>
