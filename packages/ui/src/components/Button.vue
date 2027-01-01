<script setup lang="ts">
import UButton from "@nuxt/ui/components/Button.vue";
import { computed } from "vue";

export interface ButtonProps {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
}

const props = withDefaults(defineProps<ButtonProps>(), {
  variant: "primary",
  size: "md",
});

const look = computed(() => {
  switch (props.variant) {
    case "secondary":
      return { color: "neutral", variant: "outline" } as const;
    case "ghost":
      return { color: "neutral", variant: "ghost" } as const;
    default:
      return { color: "primary", variant: "solid" } as const;
  }
});

// White text needs 4.5:1; the default primary green is too light for it in the light theme.
const contrast = computed(() =>
  props.variant === "primary"
    ? "bg-primary-700 hover:bg-primary-800 active:bg-primary-800 disabled:bg-primary-700 aria-disabled:bg-primary-700 dark:bg-primary dark:hover:bg-primary/75 dark:active:bg-primary/75 dark:disabled:bg-primary dark:aria-disabled:bg-primary"
    : undefined,
);
</script>

<template>
  <UButton
    :color="look.color"
    :variant="look.variant"
    :size="size"
    :disabled="disabled"
    :class="contrast"
  >
    <slot />
  </UButton>
</template>
