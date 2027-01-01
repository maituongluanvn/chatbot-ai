<script setup lang="ts">
import USelect from "@nuxt/ui/components/Select.vue";
import { computed } from "vue";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

const props = defineProps<{ modelValue: string; options: SelectOption[]; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

// Reka UI does not allow an empty string as an option value, so an empty choice uses this instead.
const EMPTY = "\u0000empty";
const hasEmpty = computed(() => props.options.some(({ value }) => value === ""));
const items = computed(() =>
  props.options.map((option) => (option.value === "" ? { ...option, value: EMPTY } : option)),
);
const value = computed(() =>
  props.modelValue === "" && hasEmpty.value ? EMPTY : props.modelValue,
);

const onUpdate = (next: unknown) => {
  if (typeof next !== "string") return;
  emit("update:modelValue", next === EMPTY ? "" : next);
};
</script>

<template>
  <USelect
    class="w-full"
    :model-value="value"
    :items="items"
    value-key="value"
    label-key="label"
    :disabled="disabled"
    @update:model-value="onUpdate"
  />
</template>
