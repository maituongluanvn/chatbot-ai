<script setup lang="ts">
import UInput from "@nuxt/ui/components/Input.vue";
import { computed, useAttrs } from "vue";

export interface InputProps {
  modelValue: string;
  placeholder?: string;
  disabled?: boolean;
  type?: string;
}

defineOptions({ inheritAttrs: false });

const props = defineProps<InputProps>();
const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

const attrs = useAttrs();
// Callers style the input itself (for example the rounded search field), not the root wrapper.
const controlClass = computed(() => attrs.class as string | undefined);
const restAttrs = computed(() =>
  Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== "class")),
);

/** A number field gives a number back; the models here hold strings. */
const onUpdate = (value: string | number | null | undefined) => {
  emit("update:modelValue", value == null ? "" : String(value));
};
</script>

<template>
  <UInput
    v-bind="restAttrs"
    class="w-full"
    :ui="{ base: controlClass }"
    :model-value="props.modelValue"
    :type="props.type || 'text'"
    :placeholder="props.placeholder"
    :disabled="props.disabled"
    @update:model-value="onUpdate"
  />
</template>
