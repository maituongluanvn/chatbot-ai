/**
 * The solid primary button palette. White text needs 4.5:1, so the light theme uses primary-700
 * and primary-800 on hover and press instead of Nuxt UI's primary-500 (2.22:1). The important
 * flag keeps these ahead of Nuxt UI's own `bg-primary`, `hover:bg-primary/75` and
 * `active:bg-primary/75` utilities regardless of CSS order. Dark mode keeps Nuxt UI's
 * primary-400 with dark inverted text.
 */
export const PRIMARY_BUTTON_CLASS =
  "bg-primary-700! text-inverted hover:bg-primary-800! active:bg-primary-800! disabled:bg-primary-700! aria-disabled:bg-primary-700! dark:bg-primary! dark:hover:bg-primary/75! dark:active:bg-primary/75! dark:disabled:bg-primary! dark:aria-disabled:bg-primary!";
