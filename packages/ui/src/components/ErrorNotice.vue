<script setup lang="ts">
import Button from "./Button.vue";

defineProps<{ message: string; canRetry?: boolean }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <div role="alert" class="rounded-card border border-danger p-4">
    <p class="text-danger wrap-anywhere">{{ message }}</p>
    <Button v-if="canRetry" variant="secondary" size="sm" class="mt-3" @click="emit('retry')">
      Try again
    </Button>
  </div>
</template>
