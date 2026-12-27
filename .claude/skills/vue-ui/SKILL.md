---
name: vue-ui
description: How to build and check screens in this project with Vue, Tailwind and the DESIGN.md style. Use when creating or changing any component, page or style in apps/chat, apps/admin or packages/ui.
---

# Vue UI work

1. Read `DESIGN.md`. For the look of a component it does not cover, see
   `docs/design/apple-reference.md`. `DESIGN.md` wins when they differ.
2. Look in `packages/ui` first. Extend a shared component instead of copying it. Put a
   component there once both apps need it.
3. Use the token names in `packages/ui/src/styles.css`: `bg-canvas` for the page,
   `bg-surface` for raised areas, then `text-ink`, `border-hairline` and so on. No hex
   values, no Tailwind palette colors such as `bg-blue-50`, and no `dark:` classes.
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
- axe reports no findings (`tests/e2e/experience.spec.ts`; add new screens to it)
- `scripts/update-screenshots.sh` passes. After a wanted change, add `--update-snapshots=all` and look at the pictures.
  It needs the default ports: on others the origin check refuses the WebSocket
- One blue pill per view, no shadows, no gradients

## Lessons

- Dark text on dark bubbles: `dark:` classes followed the system setting while the color
  tokens did not. The tokens now switch with `prefers-color-scheme`, so use only tokens.
