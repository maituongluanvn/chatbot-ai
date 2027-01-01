---
name: vue-ui
description: How to build and check screens in this project with Vue, Tailwind and the DESIGN.md style. Use when creating or changing any component, page or style in apps/chat, apps/admin or packages/ui.
---

# Vue UI work

1. Read `DESIGN.md`.
2. Look in `packages/ui` first. Extend a shared component instead of copying it. Put a
   component there once both apps need it.
3. Use the token names in `packages/ui/src/styles.css`: `bg-canvas` for the page,
   `bg-surface` for glass areas, `bg-raised` for cards and fields, then `text-ink`, `border-hairline` and so on. No hex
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
  It needs the default ports: on others the origin check refuses the WebSocket. `all` also rewrites pictures that
  were within tolerance; commit only those that failed before. Locally the spec is skipped without `SCREENSHOTS`.
- A new field in a shared schema that the admin app parses goes into `ADMIN_DATA` in `screenshots.spec.ts` too, or
  that page never loads in CI. A mocked `/api/sign-in-options` in a test needs every field of `SignInOptionsSchema`.
- A second compose stack on other ports: pass `CHAT_PORT`/`ADMIN_PORT` to `docker compose up` for Playwright from the
  host (else every POST is 403 from the Origin check), and leave them out for `scripts/update-screenshots.sh`, which
  calls the apps on 5173/5174 inside the container.
- One dark pill per view, cobalt only on send, no shadows, no gradient but `sky`

## Lessons

- A dialog that tells its parent `close` only on the native `close` event can lose an
  immediate reopen (Escape, then Enter): the event arrives after the second click. The
  shared Dialog handles `@cancel.prevent` and emits close at once.
- Dark text on dark bubbles: `dark:` classes followed the device setting while the color
  tokens did not. The tokens now switch with `data-theme` on `<html>` (set by the head
  script before first paint for the chat app) and with `prefers-color-scheme` when no
  theme is chosen, so use only tokens.
- A page path that starts with `/agents` or `/api` never reaches the app: the Vite proxy matches by prefix, and the
  Worker runs first for those paths. Name pages differently, as `/my-agents` is.
- After a few screenshot failures, later ones fail with `reading 'split'` in `signed-in.ts`: each new worker takes the
  next block of seeded users and they run out. Fix or update the first failures, then run again.
- A menu inside a list row (the Models page `RowMenu`) uses fixed positioning clamped to the viewport and flips above
  when near the bottom, so the last row's menu stays on screen on a phone; it closes on outside pointerdown, and
  Escape closes it and returns focus to the trigger.
- `screenshots.spec.ts` takes the phone `admin-menu` picture while on the last page of the admin screens loop
  (settings); add a new admin page before settings, or that picture changes.
- `signInAsAdmin` in `tests/e2e/admin.spec.ts` only clicks "Sign in". Wait for the Overview heading before
  `page.goto`, or the login request is cut off and the page lands on `/login`.
