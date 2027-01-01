<script setup lang="ts">
import UTextarea from "@nuxt/ui/components/Textarea.vue";

defineProps<{
  modelValue: string;
  disabled?: boolean;
  /** Without a frame, for a box that has its own. */
  bare?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const onUpdate = (value: string | number | null | undefined) => {
  emit("update:modelValue", value == null ? "" : String(value));
};
</script>

<template>
  <UTextarea
    class="w-full"
    :model-value="modelValue"
    :variant="bare ? 'none' : 'outline'"
    :disabled="disabled"
    @update:model-value="onUpdate"
  />
</template>
