---
name: vue-ui
description: How to build and check screens in this project with Vue, Tailwind and the DESIGN.md style. Use when creating or changing any component, page or style in apps/chat, apps/admin or packages/ui.
---

# Vue UI work

1. Read `DESIGN.md`. For the look of a component it does not cover, see
   `docs/design/apple-reference.md`. `DESIGN.md` wins when they differ.
2. Look in `packages/ui` first. Extend a shared component instead of copying it. Put a
   component there once both apps need it.
3. Use Tailwind token names such as `bg-surface` and `text-ink-muted`. No hex values and
   no arbitrary colors.
4. Build every state: empty, loading, error, disabled, long text and no connection.
5. Keep server calls in composables or an API module, not in components. Validate
   responses with the Zod schemas in `packages/shared`.
6. Treat model output as untrusted. Never pass it to `v-html` without the project's
   sanitizing renderer.

## Check before you finish

Open the screen in a browser and look at screenshots. Passing tests do not show that it
looks right.

- 390px and 1280px wide, light and dark
- Keyboard only: visible focus, sensible order, Escape closes menus and dialogs
- Streaming does not move the page when the user has scrolled up
- axe reports no serious findings
- One blue pill per view, no shadows, no gradients

## Lessons

None yet. The `wrap-up` skill adds them here.
