# Source
The visual style follows docs/design/apple-reference.md (from
github.com/VoltAgent/awesome-design-md, MIT license, commit 990a5dc). Keep its
license notice. Where this file differs from the reference, this file wins.

# Tokens
Define every token once in packages/ui as Tailwind 4 @theme variables, with names
for their purpose (canvas, surface, ink, ink-muted, hairline, action, danger).
Components never contain a hex value.

  Purpose        Light      Dark
  canvas         #ffffff    #000000
  surface        #f5f5f7    #272729
  ink            #1d1d1f    #ffffff
  ink-muted      #6e6e73    #cccccc
  hairline       #e0e0e0    #424245
  action fill    #0066cc    #0066cc   (white text on it)
  link           #0066cc    #2997ff
  focus ring     #0071e3    #2997ff
  danger text    #b3261e    #ff6961
  code keyword   #9b2393    #ff8cc0   (highlighted code, on surface)
  code string    #146c2e    #8be08b
  code value     #8a4600    #ffb870
  code comment   #5d6470    #a9afb7

# Type
- Stack: system-ui, -apple-system, BlinkMacSystemFont, "Inter", sans-serif.
  Self-host Inter. Never add SF Pro font files.
- Answers and forms 17px / 1.47 / -0.374px. Sidebar, tables and buttons 14px.
- Weights 400 and 600 only. Headlines 600, 40px on an empty chat, 28px on phones.
- Inputs are never below 16px, so iOS does not zoom the page.

# Shape and depth
- Corners: 8px for small buttons and images, 18px for cards, bubbles and the
  composer, full pill for main actions, chips and search. Nothing in between.
- No gradients. No shadows, including on menus and dialogs: use a hairline and a
  surface change, plus a dimmed backdrop for dialogs.
- Frosted bars: canvas at 80% with saturate(180%) blur(20px), and a solid
  fallback when the browser or user setting does not allow transparency.

# Behavior
- Blue means interactive. Do not use it for decoration or status.
- One blue pill per view, for the main action.
- Pressed buttons scale to 0.95. Turn this off for prefers-reduced-motion.
- Focus ring: 2px, always visible for keyboard use.
- Status never depends on color alone. Add text or an icon.
- Text contrast at least 4.5:1, control borders that matter at least 3:1.
- Input borders use #86868b in light and #7a7a7a in dark, because hairline is too
  faint to mark a control.

# Do not use
Apple logos, product photos, product names or marketing copy.
