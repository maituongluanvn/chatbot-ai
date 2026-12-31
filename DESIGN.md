# Source
The visual style is adapted from the DeepSeek analysis by getdesign.md, listed at
github.com/VoltAgent/awesome-design-md (design-md/deepseek/DESIGN.md). It is not affiliated
with DeepSeek, and the file itself is not copied here because it has its own license. This
file is the only one to follow. It differs from the source where a chat app or its
accessibility needs it.

The idea: a quiet page, one glass prompt box on a pale blue sky, thin geometric headlines,
and cobalt blue only on the round send button. Dark mode is near-black with a navy glow. The
theme is System, Light or Dark, chosen in Settings and kept in this browser.

# Tokens
Every token is defined once in packages/ui/src/styles.css, with a name for its purpose.
Components never contain a hex value.

  Purpose        Light      Dark
  canvas         #f9f8f8    #0a0a0a   (the page)
  surface        #ebf2f9    #1a2230   (glass: sidebar, bubbles, chips, quiet buttons)
  raised         #ffffff    #141414   (cards, dialogs, fields)
  sky            #becfea    #254163   (only in the "sky" background)
  ink            #1e232c    #ffffff
  ink-muted      #575757    #a0a4ab
  headline       #152443    #ffffff
  hairline       #dfe3ea    #2a2e36
  control        #737983    #7a7f88   (borders of fields, at least 3:1)
  action         #17181c    #ffffff   (main button, with on-action text)
  on-action      #ffffff    #0a0a0a
  accent         #4176e6    #4176e6   (the send button and nothing else)
  link           #2b5fcf    #7da5f5
  focus          #2b5fcf    #7da5f5
  danger         #b3261e    #ff6961
  code-surface   #1d1d1d    #1d1d1d   (code is dark in both modes)

# Type
- Montserrat 400 for headlines ("font-display"), 28px on phones and 40px above. Size carries
  them, never weight.
- Be Vietnam Pro 400 and 500 for everything else. No 600 or 700 anywhere.
- A font must have every Vietnamese letter. One that lacks some mixes two fonts inside a word.
- All fonts are self-hosted. The Content-Security-Policy blocks font sites.
- Answers and forms 16px / 1.6. Sidebar, tables and small buttons 14px.
- Inputs are never below 16px, so iOS does not zoom the page.

# Shape and depth
- Corners: 10px (rounded-lg) for small buttons, code and images, 12px (rounded-control) for
  fields, 16px (rounded-card) for cards and dialogs, 18px (rounded-bubble) for messages, 24px
  (rounded-composer) for the prompt box, full pill for buttons.
- "sky" is the one gradient: behind the start page, an empty chat and both sign-in pages.
- Glass is a translucent fill with a 12px blur, with a solid fallback. Only on the prompt box.
- No shadows. Use a hairline or a change of surface, and a dimmed backdrop for dialogs.
- An empty chat shows the headline with the prompt box right under it, in the middle. After the
  first message the box is at the bottom.
- Lists are separated by hairlines. Cards are for things with their own actions.

# Behavior
- Main action: one near-black pill per view, white in dark mode. Cobalt stays on send.
- Links are blue and underlined in text.
- Pressed buttons scale to 0.95, except with prefers-reduced-motion.
- Focus ring: 2px, always visible for keyboard use.
- Status never depends on color alone. Add text or an icon.
- Text contrast at least 4.5:1, control borders and icons at least 3:1. The source's lighter
  greys (#81858c for text) fail this, so they are not used.

# App icon
- Chat: a blue and pink L with a white spark on navy, the only place for these gradients. Admin: two sliders on near-black, white in dark mode.
- Each app has favicon.svg and a 180px apple-touch-icon.png in its public folder. A change to one needs both.

# Do not use
DeepSeek's name, logo, whale, slogans, product images or marketing copy.
