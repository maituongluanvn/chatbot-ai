<script setup lang="ts">
export interface ButtonProps {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
}

const props = withDefaults(defineProps<ButtonProps>(), {
  variant: "primary",
  size: "md",
});
</script>

<template>
  <button
    :class="[
      'inline-flex items-center justify-center font-medium transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
      props.variant === 'primary' && 'bg-primary text-white hover:bg-primary-hover disabled:opacity-50',
      props.variant === 'secondary' && 'bg-secondary text-ink hover:bg-secondary-hover disabled:opacity-50',
      props.variant === 'ghost' && 'text-ink hover:bg-surface-hover disabled:opacity-50',
      props.size === 'sm' && 'px-3 py-1.5 text-sm',
      props.size === 'md' && 'px-4 py-2 text-base',
      props.size === 'lg' && 'px-6 py-3 text-lg',
      props.disabled && 'cursor-not-allowed',
    ]"
    :disabled="props.disabled"
  >
    <slot />
  </button>
</template>
