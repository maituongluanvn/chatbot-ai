<script setup lang="ts">
import USelect from "@nuxt/ui/components/Select.vue";
import { computed, onMounted, ref, useTemplateRef } from "vue";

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

const select = useTemplateRef<{ triggerRef?: HTMLElement }>("select");
// A list in a native modal dialog is inert outside it, so draw it inside the dialog.
const portal = ref(true);

onMounted(() => {
  if (select.value?.triggerRef?.closest("dialog")) portal.value = false;
});

const onUpdate = (next: unknown) => {
  if (typeof next !== "string") return;
  emit("update:modelValue", next === EMPTY ? "" : next);
};
</script>

<template>
  <USelect
    ref="select"
    class="w-full"
    :portal="portal"
    :model-value="value"
    :items="items"
    value-key="value"
    label-key="label"
    :disabled="disabled"
    @update:model-value="onUpdate"
  />
</template>
