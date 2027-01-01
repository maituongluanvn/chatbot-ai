<script setup lang="ts">
import UButton from "@nuxt/ui/components/Button.vue";
import { computed } from "vue";
import { PRIMARY_BUTTON_CLASS } from "./buttonClasses";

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

// Shared palette keeps white text at 4.5:1 in the light theme.
const contrast = computed(() => (props.variant === "primary" ? PRIMARY_BUTTON_CLASS : undefined));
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
