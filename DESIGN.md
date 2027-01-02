# Design system
Both apps use Nuxt UI 4's default design system: primary green, neutral slate, the default
`--ui-radius` (0.25rem) and Nuxt UI shadows. Nuxt UI components and semantic utilities are the
look; screens keep their structure, texts, routes and calls to the server. This file is the design
authority for UI work. The choice, and why it replaced the DeepSeek-adapted look, is in
`docs/decisions.md` (2027-01-01).

The theme is System (default), Light or Dark, chosen in Settings in the chat app and kept in this
browser. The admin app follows the device. Both add or remove `dark` on `<html>` before the first
paint, through `public/theme.js`.

# Tokens
- Tokens are defined once in `packages/ui/src/styles.css` and configured once in
  `packages/ui/nuxt-ui.mjs` (`nuxtUiOptions`).
- Use Nuxt UI semantic utilities: `bg-default`, `bg-muted`, `bg-elevated`, `bg-accented`,
  `text-default`, `text-toned`, `text-muted`, `text-highlighted`, `border-default`, `border-muted`,
  `text-primary`, `bg-primary`, `bg-error`, `text-error`, and `--ui-*` variables.
- Components never contain hex values or raw Tailwind palette colours (`slate-700`, `green-500`, ...).
  Nuxt UI alias shades (`primary-700`, `error-700`, `warning-800`, `success-700`,
  `outline-primary-600`, ...) are allowed when a semantic alias is below the contrast rules. A
  one-off contrast need uses a Nuxt UI variant, a semantic class or an alias shade. The custom
  `--code-*` tokens in `styles.css` are the only private palette, because code blocks stay dark
  in both modes.
- Nuxt UI's palette is copied into `styles.css` as static CSS custom properties because CSP blocks
  the inline `<style>` its colors plugin creates. It must stay in sync with `ui.colors` in
  `nuxt-ui.mjs` (defaults: primary green, neutral slate). Neutral-900 is `#0f172a`
  (rgb(15, 23, 42)) rather than the raw oklch `#0f172b` (rgb(15, 23, 43)), a 1/255 difference the
  theme tests expect.
- Accessibility overrides live in `styles.css` after Nuxt UI's theme. `--ui-border-accented` is
  neutral-500 in both themes (Nuxt UI's neutral-300/700 is below 3:1); `--ui-text-dimmed` is
  neutral-500 in light and neutral-400 in dark (Nuxt UI's neutral-400/500 is below 4.5:1 for
  placeholders). Focus outlines and rings on Nuxt UI controls use primary-600 in light and
  primary-400 in dark, not Nuxt UI's 25%-alpha outline and primary-500 ring. Solid primary
  buttons and the one primary link share `PRIMARY_BUTTON_CLASS` from `packages/ui`: primary-700
  with primary-800 on hover/active in light, primary-400 in dark, marked important so Nuxt UI's
  `hover:bg-primary/75` cannot win by CSS order. Subtle alerts use `text-highlighted!` because
  their variant colour (`text-primary`, `text-warning`) is below 4.5:1 in light mode.

# Type
- Be Vietnam Pro is the only font, self-hosted via `@fontsource/be-vietnam-pro` 400, 500, 600 and
  700. `--font-sans` and `--font-display` both name it. Montserrat and the thin display headline
  are gone.
- Headings use 600 or 700 through Nuxt UI's type hierarchy; body and UI copy use 400 or 500.
- A font must have every Vietnamese letter. One that lacks some mixes two fonts inside a word.
- Answers and forms 16px / 1.6. Sidebar, tables and small buttons 14px. Inputs are never below
  16px, so iOS does not zoom the page.

# Shape, depth and icons
- Corners follow Nuxt UI's default radius (`--ui-radius: 0.25rem`) and Tailwind's scale; no
  app-specific radii. Nuxt UI shadows are allowed; the old sky gradient, glass blur and
  "no shadows" rule are gone.
- One main action per view uses the solid primary button; send is a primary icon button. Secondary
  actions use outline or ghost neutral buttons. Links in content are underlined; navigation and
  utility links (for example the sidebar account link and the TextPage link) may underline on
  hover only.
- Use Nuxt UI components where they fit: `UButton`, `UInput`, `UTextarea`, `USelect`,
  `UCheckbox`, `URadioGroup`, `UFormField`, `UModal`, `USlideover`, `UProgress`, `UCard`, `UBadge`,
  `UAlert`, `USkeleton`, `UEmpty`, `USeparator`, `UKbd`, `UIcon`, and `UApp` + `useToast`. Shared
  patterns are wrapped in `packages/ui/src/components`; never copy a styled component into an app.
  The shared `Tabs` wrapper and the admin `RowMenu` stay custom on plain elements.
- Icons are Lucide through Nuxt UI's `UIcon` or `icon` props (`i-lucide-*`). `@iconify-json/lucide`
  is bundled at build time through `icon.clientBundle.scan`; nothing is requested from an Iconify
  host at runtime.

# Components and imports
- Shared components come from `@chatbot-ai/ui/components`; a one-off Nuxt UI component is imported
  explicitly from `@nuxt/ui/components/*.vue`. Apps import styles from `@chatbot-ai/ui/styles.css`
  and shared Nuxt UI options and the CSP plugin from `@chatbot-ai/ui/vite`.
- Nuxt UI runs in plain Vue 3 + Vite mode: each app adds `ui()` from `@nuxt/ui/vite`, installs
  `@nuxt/ui/vue-plugin` in `main.ts`, and wraps its root in `UApp`.
- Auto-imports are off (`autoImport: false`, `components: false`). Import components and
  composables explicitly (`@nuxt/ui/components/Button.vue`, `@nuxt/ui/composables`, ...). Never
  commit generated Nuxt UI files (`.nuxt-ui`, `.d.ts`); `prepare-ui.mjs` writes
  `node_modules/.nuxt-ui` before `vue-tsc`, so a clean checkout typechecks before any build.
- Existing lists stay semantic lists styled with Nuxt UI surfaces; `UTable` is not introduced for
  them in this change.
- Model output is rendered as parsed Vue nodes, never raw HTML in `v-html`.

# CSP and offline
- CSP headers stay unchanged (`apps/*/public/_headers`): `style-src 'self'`, `script-src 'self'`,
  `font-src 'self'`, `connect-src 'self'`. No external fonts, icons or styles, and no inline
  `<style>` or `<script>`.
- Pre-paint theme scripts are external files (`public/theme.js`), never inline script.
- `nuxtUiCspPlugin()` in `packages/ui/nuxt-ui.mjs` is required. It replaces Nuxt UI's runtime
  colors plugin (which injects an inline `<style>`) with the static palette in `styles.css`, and
  patches admin's colour-mode plugin to `useDark({ disableTransition: false })` because VueUse's
  default also injects a `<style>`. The plugin throws when the `useDark()` target is missing after
  a Nuxt UI upgrade; re-check the shim then.
- Never add a component or library that injects styles at runtime. `launch.spec.ts` serves the
  built chat and admin apps from their Workers with the shipped `_headers`, and fails on CSP
  console errors; Docker Compose maps the built admin Worker at port 8788 for that test. The admin
  smoke opens a row menu and a dialog with a portalled select. `experience.spec.ts` runs against
  the Vite dev servers, which send no CSP header, so it only checks for requests to
  `iconify.design` there.

# Accessibility
- Text contrast at least 4.5:1; control borders and icons at least 3:1. Check both themes. The
  token overrides above keep input and secondary-control borders, placeholders, focus outlines
  and rings, subtle alerts and solid primary buttons at those ratios. Playwright checks the
  computed contrast of a hovered primary button, focused primary button and select, the
  guest-limit and image-model alerts, input borders and placeholders, in both themes where
  relevant.
- Visible keyboard focus on every control. Escape closes overlays and menus and focus returns to
  the trigger. Modals trap focus while open, and chat shortcuts do not fire while a modal or
  select is open.
- Status never depends on colour alone: add text or an icon, and announce async status in a live
  region.
- Respect `prefers-reduced-motion`; press feedback scales only when motion is allowed.
- Long Vietnamese labels must not overflow at 390px. Controls have visible labels or accessible
  names; icon-only buttons need an accessible name.
- Axe checks in `tests/e2e/experience.spec.ts` must stay clean in both themes and both sizes.

# App icon
- Chat: a blue and pink L with a white spark on navy, the only place for these gradients. Admin:
  two sliders on near-black, white in dark mode.
- Each app has `favicon.svg` and a 180px `apple-touch-icon.png` in its `public` folder. A change
  to one needs both.

# Do not use
- Montserrat or any font without full Vietnamese coverage; external font or icon CDNs.
- Hex values or raw Tailwind palette colours (`slate-700`, `green-500`) in components; use
  semantic utilities or Nuxt UI alias shades for contrast. And the old DeepSeek-adapted tokens and
  utilities (`--canvas`, `--surface`, `--raised`, `--sky`, `--ink`, `--headline`, `--hairline`,
  `--control`, `--action`, `bg-canvas`, `bg-surface`, `bg-raised`, `bg-action`, `text-ink`,
  `text-headline`, `border-hairline`, `border-control`, `bg-accent`, `text-link`, `text-focus`,
  `text-danger`, `bg-danger`, `border-danger`, `rounded-control`, `rounded-card`,
  `rounded-bubble`, `rounded-composer`, `sky`, `glass`, `headline`).
- Inline `<style>`/`<script>`, runtime Iconify requests, or bypassing `nuxtUiCspPlugin()`.
- React, or any package entry point ending in `/react`.
- DeepSeek's name, logo, whale, slogans, product images or marketing copy.
- Generated `.nuxt-ui` files in git, or auto-imports.
- Raw model output in `v-html`.
