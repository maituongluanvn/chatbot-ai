<script setup lang="ts">
import UInput from "@nuxt/ui/components/Input.vue";

export interface InputProps {
  modelValue: string;
  placeholder?: string;
  disabled?: boolean;
  type?: string;
}

const props = defineProps<InputProps>();
const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

/** A number field gives a number back; the models here hold strings. */
const onUpdate = (value: string | number | null | undefined) => {
  emit("update:modelValue", value == null ? "" : String(value));
};
</script>

<template>
  <UInput
    class="w-full"
    :model-value="props.modelValue"
    :type="props.type || 'text'"
    :placeholder="props.placeholder"
    :disabled="props.disabled"
    @update:model-value="onUpdate"
  />
</template>
