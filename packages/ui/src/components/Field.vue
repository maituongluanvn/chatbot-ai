<script setup lang="ts">
import UFormField from "@nuxt/ui/components/FormField.vue";

defineProps<{ label: string; hint?: string }>();

// text-toned keeps 4.5:1 on the page background, where muted is just under it.
// Long hints wrap below the label, with long tokens broken, so they never widen the page.
const fieldUi = {
  labelWrapper: "flex-wrap",
  hint: "text-toned wrap-anywhere",
  description: "text-toned wrap-anywhere",
  help: "text-toned wrap-anywhere",
};
</script>

<template>
  <UFormField :label="label" :hint="hint" :ui="fieldUi">
    <slot />
  </UFormField>
</template>
