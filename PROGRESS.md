# Progress

Loaded into every session: keep it under 60 lines and 5,000 bytes. Replace old text; git holds the history.
Other settled choices and their reasons: `docs/decisions.md`.

## Now

- **Built:** M0-M9, #31 step 1 (languages), #37 (agents), #57/#59/#61 (guest chat), #63 (domain), #79 (gateway/models), #81 (web search), #43 step 1 (usage), #34 steps 1-2 (projects, memory), #70 (theme), #83, #85 (admin accounts), #72/#105 (usage bars), #90 (model rows), #88/#87 (Logs), #93, #101 (CI), #103 (Nuxt UI).
- **Next:** #89 (Users; plan in `docs/superpowers/plans/2026-12-31-admin-pages.md`), then #38, #34 step 3 (needs #38), #43 step 2 (Auto), #71 (files).
- **Blocked:** #41 needs #38 and its own domain. #46 (premium #39/#40/#42/#44) waits behind #45.

## Open tasks

Not seen on the deployed site; passed locally, mostly on the mock.
- A real gateway, token and model ID on Connection (#79), `openai/...` too (needs credits): "Workers AI Read" suffices, and `explainProbe` names the right value (2001/7003 lack a doc).
- A real model writing titles, edits, reasoning and memory; a real OpenAI web search (#81): the fee in the usage, the sources, Stop mid-search.
- Two accounts cannot see or reach each other's chats (needs a second account, open sign-ups, Turnstile keys); each admin role sees only its own pages.
- A guest keeps their chats after a real Google or GitHub sign-in (#57); only a stub was tried.
- After a default switch, an open chat uses the new model on its next message.
- An image and a PDF get an answer, and deleting the chat leaves nothing in R2; `toMarkdown` has no local sim.
- An alert from a forced failure reaches a real webhook; 410 and 429 were only imitated.
- Closing sign-ups from the admin site. No restore drill: no staging.
- #70/#85/#87/#88/#90/#103/#105 are merged, not deployed (Nuxt UI: local and screenshots only). For #87 also real chat-turn and failed-login rows, and daily `logs.cleaned`.

Other:
- Only gpt-oss-120b answers chats (others need Workers Paid or credits): Auto (#43 step 2) has nothing to route between, no model has its own limit, so the chat bar (#105) showed day totals only. Usage counted mock answers.
- Production was deployed from here. The GitHub deploy fails (#77): no `CLOUDFLARE_ACCOUNT_ID` in the step, token lacks D1 Edit (7500). "Deploy production" ships master at once, no test gate (#101).

## Waiting for the owner

- Whether the chat needs a second "Sign in" button at the top right.
- Whether #93 can be closed: its cleanup is on master (`6723cac`, `0269d18`); PR #94 was closed unmerged.
- Approve the texts in `apps/chat/src/locales/vi.ts`, in both languages: #31 terms/privacy, #70 Settings, #79/#81 data sharing, #85 sign-in/privacy, #72 usage, #37/#34 agents and projects, four `agentTemplates`.
- Secrets and settings: `CLOUDFLARE_ACCOUNT_ID` and D1 Edit on `CLOUDFLARE_API_TOKEN` (#77); `ALERT_WEBHOOK_URL` (`pnpm --filter api run set-alert-webhook`); Turnstile keys; new Google and GitHub client secrets (the first leaked into a chat; #85 shows those buttons); logs off in the AI Gateway settings (the privacy page says prompts are not logged).
- A second chat account, the contact in `apps/chat/src/lib/operator.ts`, a restore-drill decision.

## Decisions that are easy to undo by mistake

- The token key comes from `BETTER_AUTH_SECRET`; there is no `CONNECTION_KEY`. `ai_connection` has one row whose
  version only grows: never delete it. A token that cannot be read stops chats and never falls back to the environment.
- Reload, reconnect and other tabs all ask the server for the running answer and replay it from its first chunk. Never
  append another tab's live chunks: text is lost or repeated.
- `conversations.user_id` has no foreign key: a cascade would skip clearing the Durable Object.
- A project's instructions live only in its `ProjectStore` Durable Object. `clear()` leaves a "cleared" mark that
  refuses later writes; never remove it, or an edit racing a delete leaves text that nothing deletes.
- A project's memory lives in the same object, newest first, and reaches a turn only through `setupOf` within
  2,000 tokens. `uses_memory` is checked in D1 before the save call, so off means no call and nothing sent.
- Quotas: check and reserve in one `INSERT ... SELECT ... WHERE`, keyed `conversation:request`, before the message is
  saved. Never read a total and write after, not even in one `batch()`.
- Admin rules are conditions in the SQL of the write, and the audit row depends on `changes()`.
- Guests: the limit is in the reservation `INSERT`; `moveGuest` deletes the guest, so keep `disableDeleteAnonymousUser`.
- Only the Better Auth routes in `AUTH_ROUTES` are open. A new feature adds its own.
- One deployed environment, production. "Staging" means the deployed site. Merging does not deploy.
- UI is Nuxt UI 4 (`DESIGN.md`, #103). CSP `style-src 'self'`: static colors in `styles.css` via `nuxtUiCspPlugin()`; keep `PRIMARY_BUTTON_CLASS`/`text-highlighted!`.
