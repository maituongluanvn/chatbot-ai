<script setup lang="ts">
import UTextarea from "@nuxt/ui/components/Textarea.vue";
import { computed, useAttrs } from "vue";

defineProps<{
  modelValue: string;
  disabled?: boolean;
  /** Without a frame, for a box that has its own. */
  bare?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

defineOptions({ inheritAttrs: false });

const attrs = useAttrs();
// Callers style the textarea itself (for example its auto-grow and resize), not the root wrapper.
const controlClass = computed(() => attrs.class as string | undefined);
const restAttrs = computed(() =>
  Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== "class")),
);

const onUpdate = (value: string | number | null | undefined) => {
  emit("update:modelValue", value == null ? "" : String(value));
};
</script>

<template>
  <UTextarea
    v-bind="restAttrs"
    class="w-full"
    :ui="{ base: controlClass }"
    :model-value="modelValue"
    :variant="bare ? 'none' : 'outline'"
    :disabled="disabled"
    @update:model-value="onUpdate"
  />
</template>
