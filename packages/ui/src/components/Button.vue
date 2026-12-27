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
      'inline-flex items-center justify-center font-medium transition',
      'rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      'enabled:active:scale-95 motion-reduce:enabled:active:scale-100',
      props.variant === 'primary' && 'bg-action text-on-action enabled:hover:opacity-85 disabled:opacity-50',
      props.variant === 'secondary' && 'border border-control bg-surface text-ink enabled:hover:bg-raised disabled:opacity-50',
      props.variant === 'ghost' && 'text-ink hover:bg-surface disabled:opacity-50',
      props.size === 'sm' && 'px-3 py-1.5 text-sm',
      props.size === 'md' && 'px-5 py-2.5 text-[15px]',
      props.size === 'lg' && 'px-6 py-3 text-lg',
      props.disabled && 'cursor-not-allowed',
    ]"
    :disabled="props.disabled"
  >
    <slot />
  </button>
</template>
