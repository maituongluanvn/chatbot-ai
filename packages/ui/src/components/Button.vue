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
      'inline-flex items-center justify-center font-semibold transition',
      'rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      'enabled:active:scale-95 motion-reduce:enabled:active:scale-100',
      props.variant === 'primary' && 'bg-action text-white disabled:opacity-50',
      props.variant === 'secondary' && 'bg-surface text-ink disabled:opacity-50',
      props.variant === 'ghost' && 'text-ink hover:bg-surface disabled:opacity-50',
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
