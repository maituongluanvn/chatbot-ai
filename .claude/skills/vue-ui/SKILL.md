---
name: vue-ui
description: How to build and check screens in this project with Vue, Tailwind and the DESIGN.md style. Use when creating or changing any component, page or style in apps/chat, apps/admin or packages/ui.
---

# Vue UI work

1. Read `DESIGN.md`.
2. Look in `packages/ui` first. Extend a shared component instead of copying it. Put a
   component there once both apps need it.
3. Use Nuxt UI's semantic utilities (`bg-default`, `bg-elevated`, `bg-muted`, `bg-accented`,
   `text-default`, `text-highlighted`, `text-toned`, `text-muted`, `border-default`, `text-primary`)
   and the tokens in `packages/ui/src/styles.css`. No hex values and no raw Tailwind palette colors
   (`bg-blue-50`); Nuxt UI alias shades (`text-primary-700`, `dark:text-primary-400`) are allowed for
   contrast per `DESIGN.md`. The old `bg-canvas`/`bg-surface`/`text-ink`/`sky`/`glass` tokens are gone.
4. Import Nuxt UI explicitly: components from `@nuxt/ui/components/<Name>.vue`, composables from
   `@nuxt/ui/composables` (auto-import is off). `UApp` wraps each root (chat passes its locale).
   Shared options come from `@chatbot-ai/ui/vite` (`nuxtUiOptions`, `nuxtUiCspPlugin`) in Vite/Vitest.
5. Build every state: empty, loading, error, disabled, long text and no connection.
6. Keep server calls in composables or an API module, not in components. Validate
   responses with the Zod schemas in `packages/shared`.
7. Treat model output as untrusted. Never pass it to `v-html` without the project's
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
- Main action is a solid primary button (`PRIMARY_BUTTON_CLASS` for primary buttons/send links); check
  hover and focus contrast in both themes (`tests/e2e/contrast.ts`).

## Lessons

- Dialogs use Nuxt UI `UModal` (wrapped in `packages/ui`); Escape closes and focus returns to the
  trigger. `Dialog` restores focus as soon as close starts, so Escape-then-Enter reopening works.
- Dark mode follows `.dark` on `<html>`: chat's `theme.ts`/`theme.js` set it (and `data-theme`) before
  first paint; admin uses VueUse `useDark()` via Nuxt UI's color-mode plugin plus `/theme.js`. Use
  Nuxt UI tokens/`dark:` variants, not `prefers-color-scheme`.
- Tailwind sort order beats plain overrides of Nuxt UI utilities (`text-highlighted` lost to
  `text-primary` in subtle alerts; `hover:bg-primary-800` lost to `hover:bg-primary/75`). Use `!`
  (as `text-highlighted!` and `PRIMARY_BUTTON_CLASS` do) or theme config, and measure with
  `tests/e2e/contrast.ts`.
- CSP is `style-src 'self'`: never re-enable Nuxt UI's runtime colors plugin or plain `useDark()`.
  `nuxtUiCspPlugin()` swaps the colors for the static palette in `styles.css` and passes
  `disableTransition: false` to `useDark()`; it throws when `@nuxt/ui` changes, so check on upgrades.
  Built-app CSP tests live in `launch.spec.ts` (the admin smoke uses port 8788); `experience.spec.ts`
  runs against dev, which sends no CSP header.
- Typecheck runs before any Vite run on a clean checkout: each app's `prepare-ui.mjs` resolves the Vite
  config to generate `node_modules/.nuxt-ui` before `vue-tsc`. Keep the `#build/ui/*` tsconfig paths.
- Nuxt UI's own labels (modal/slideover close, select empty) follow `UApp :locale`; chat passes `en`/`vi`
  from `@nuxt/ui/locale`.
- A page path that starts with `/agents` or `/api` never reaches the app: the Vite proxy matches by prefix, and the
  Worker runs first for those paths. Name pages differently, as `/my-agents` is.
- After a few screenshot failures, later ones fail with `reading 'split'` in `signed-in.ts`: each new worker takes the
  next block of seeded users and they run out. Fix or update the first failures, then run again.
- A menu inside a list row (the Models page `RowMenu`) uses fixed positioning clamped to the viewport and flips above
  when near the bottom, so the last row's menu stays on screen on a phone; it closes on outside pointerdown, and
  Escape closes it and returns focus to the trigger.
- The admin sidebar shows on every desktop admin screenshot, so adding or removing a nav entry changes them all;
  on the phone only `admin-menu` changes. After `--update-snapshots=all`, run the comparison again before you
  commit: a picture reverted as within-tolerance noise may have been a real change, and CI catches it, not you.
- `screenshots.spec.ts` takes the phone `admin-menu` picture while on the last page of the admin screens loop
  (settings); add a new admin page before settings, or that picture changes.
- `signInAsAdmin` in `tests/e2e/admin.spec.ts` only clicks "Sign in". Wait for the Overview heading before
  `page.goto`, or the login request is cut off and the page lands on `/login`.
