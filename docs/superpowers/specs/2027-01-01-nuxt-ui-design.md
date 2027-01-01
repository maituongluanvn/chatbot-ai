# Nuxt UI as the design system for both apps

## Intent
The owner finds the current look (the DeepSeek-adapted design in `DESIGN.md`) not good enough and
asked to apply [Nuxt UI](https://ui.nuxt.com/) (#103). Nuxt UI 4 works in plain Vue 3 + Vite, not
only in Nuxt: `@nuxt/ui/vite` replaces the Tailwind Vite plugin, `@nuxt/ui/vue-plugin` registers the
Vue plugins, and `@import "@nuxt/ui"` supplies the theme. Both apps already use Vue 3.5, Vite 8,
Tailwind 4.3 and Vue Router 5, which satisfy its peer ranges.

## Goals
- Both apps (chat and admin) look like Nuxt UI: default theme (primary green, neutral slate,
  default radius, Nuxt UI shadows), its typography hierarchy, its components (buttons, inputs,
  selects, modals, dropdowns, tabs, badges, alerts, skeletons, toasts, progress, empty states).
- The shared layer stays in `packages/ui`: its components keep their names and are rebuilt on Nuxt
  UI components, and the apps keep importing from `@chatbot-ai/ui/components`. Shared Nuxt UI
  configuration (colors, icons, fonts, Tailwind CSS entry) is defined once in `packages/ui`.
- `DESIGN.md` is rewritten around Nuxt UI so future UI work follows the new look.
- Same screens, routes, permissions, calls to the server, texts and behaviour.

## Non-goals
- No server, API, database or Durable Object changes.
- No feature or copy changes; no new pages.
- No data-table refactor: existing lists stay as structures and are restyled with Nuxt UI
  surfaces/components; `UTable` is not introduced in this change.
- No migration to the Nuxt framework; the apps stay Vite SPAs.

## Constraints
- **CSP** (`apps/*/public/_headers`): `style-src 'self'`, `script-src 'self'`, `font-src 'self'`,
  `connect-src 'self'`. Fonts and icons must stay self-hosted and local; no runtime Iconify API
  call. Any inline style/script that CSP blocks must be found in a real browser.
- **Fonts**: self-hosted Be Vietnam Pro remains the UI font (`400`, `500`, and now `600`, `700`
  for headings following Nuxt UI's hierarchy), because it covers Vietnamese and CSP blocks font
  sites. Montserrat and the old display-headline rule go.
- **Typecheck runs before build in CI on a clean checkout.** Nuxt UI's components import
  virtual `#build/ui/*` modules that its Vite plugin generates under each app's
  `node_modules/.nuxt-ui` when Vite runs. Typecheck must not depend on build output.
- **Accessibility and safety rules stay**: 4.5:1 text contrast, 3:1 control borders/icons, visible
  keyboard focus, Escape closes, status never by color alone, reduced-motion respected, model
  output never passed raw to `v-html`.
- **Tests**: existing unit and e2e assertions may be adapted only to the new component markup and
  interaction (e.g. a Nuxt UI select instead of a native `<select>`), never weakened. Access-check
  tests stay as they are. `experience.spec.ts` (axe) and all screenshots must pass/be updated.

## Approaches
1. **Nuxt UI components under the shared wrappers (chosen).** Rebuild `packages/ui` components on
   Nuxt UI (`UButton`, `UInput`, `UTextarea`, `USelect`, `UFormField`, `UModal`, `UTabs`,
   `UProgress`, `UCard`, `UApp`/toasts, `UIcon`). Restyle app components with Nuxt UI components
   and semantic utilities. Keeps app imports mostly unchanged and puts the look in one place.
2. Keep the hand-made kit and only copy Nuxt UI's classes/colors. Less dependency, but keeps
   maintaining dialogs, menus and focus behaviour by hand; rejected.
3. Move the apps to Nuxt (the framework). Native Nuxt UI setup, but rewrites routing, static
   serving and Workers integration for a UI change; rejected.

## Decisions
- **Look**: Nuxt UI default theme: `primary: green`, `neutral: slate`, default `--ui-radius`
  (0.25rem), Nuxt UI's shadows allowed. Drop the sky gradient, glass blur, cobalt-only-on-send
  rule and "no shadows" rule. One main action per view still uses the solid primary button; send
  is a primary icon button. App icons (favicons) stay.
- **Tokens and classes**: use Nuxt UI semantic utilities (`bg-default`, `bg-muted`, `bg-elevated`,
  `text-default`, `text-muted`, `text-highlighted`, `border-default`, `text-primary`, ...) and
  `--ui-*` variables; no hex values or Tailwind palette colors directly in components.
- **Setup**: add `@nuxt/ui` and `@iconify-json/lucide` to the pnpm catalog. Each app adds
  `ui()` from `@nuxt/ui/vite` in `vite.config.ts` (and in `vitest.config.ts` where tests mount
  components), imports `@chatbot-ai/ui/styles.css` as today, wraps its root in `UApp`, and adds
  `class="isolate"` on `#app`. `packages/ui/src/styles.css` becomes
  `@import "tailwindcss"; @import "@nuxt/ui";` plus the self-hosted fonts and any shared
  `@theme`/`--ui-*` overrides. Shared options go in a small module exported by `packages/ui`.
- **Explicit imports**: disable auto-imports (`autoImport: false`, `components: false`) and import
  components/composables explicitly (`@nuxt/ui/components/*.vue`, `@nuxt/ui/composables`). No
  generated `.d.ts` files are committed. Add `#build/ui/*` path aliases to the app tsconfigs and
  verify typecheck on a clean checkout (before any Vite run); if TypeScript cannot resolve the
  generated theme types, the plan must add the smallest deterministic step that makes a clean
  `pnpm turbo typecheck` pass, without running a build first.
- **Theme**: the chat keeps its `theme` setting (System/Light/Dark, storage key `theme`,
  `data-theme` on `<html>`, meta theme-color). It now also adds/removes `dark` on `<html>`, and
  `public/theme.js` sets both before first paint. Nuxt UI's color-mode plugin is disabled in chat
  (`colorMode: false`) so the existing module stays the single source. Admin keeps following the
  device, as today: Nuxt UI's color-mode plugin adds `dark`, with a small pre-paint script in
  `apps/admin/public/theme.js` to avoid a flash.
- **Icons**: Lucide icons through Nuxt UI's `UIcon`/`icon` props, with `@iconify-json/lucide`
  bundled at build time (`icon.clientBundle`), so nothing is fetched at runtime.
- **Toasts**: use Nuxt UI's `UApp` + `useToast`; existing message texts unchanged. The shared
  `Toast` wrapper and app call sites are adapted, not duplicated.
- **Modals and menus**: use Nuxt UI `UModal` and `UDropdownMenu` (Reka UI). The chat's
  `document.querySelector("dialog[open]")` shortcut guard and tests that assume a native `<dialog>`
  are updated to the Nuxt UI overlay (e.g. `[role="dialog"]`/modal state) without changing
  keyboard behaviour (Escape closes, focus returns to the trigger).
- **Settings selects**: Language and Theme move from native `<select>` to Nuxt UI select
  components with the same labels and accessible names; the e2e tests that use `selectOption` are
  updated to the Nuxt UI interaction. Their behaviour (apply at once, persist, blocked storage)
  stays.
- **CSP**: headers stay unchanged. If a chosen Nuxt UI component cannot work under
  `style-src 'self'`/`script-src 'self'`, stop and report it before touching the policy.
- **Docs**: rewrite `DESIGN.md` (tokens, type, shape, behaviour, do-not-use) and add a
  `docs/decisions.md` entry replacing the 2026-12-28 DeepSeek-adapted look decision.

## What's left to the builder
- Component-by-component restyle of the existing screens (chat layout/sidebar/composer/messages,
  auth/text pages, settings/usage/agent/project dialogs; admin layout/login/models/connection/
  usage/users/team/settings/logs), keeping structure and behaviour.
- Exact Nuxt UI component choice per control, and how shared wrappers expose props used today.
- Updating unit/e2e tests and regenerating screenshots, then checking 390/1280 light/dark by eye.
- Verifying the clean-checkout typecheck and vitest setups work with the Vite plugin.
