# Progress

Loaded into every session: keep it under 60 lines and 5,000 bytes. Replace old text; git holds the history.
Other settled choices and their reasons are in `docs/decisions.md`.

## Now

- **Built:** M0 to M9, step 1 of #31 (languages), #37 (agents), #57/#59/#61 (guest chat), #63 (public at
  `chatbot.mailuan.app`), #79 (gateway and model form), #81 (web search, OpenAI models), step 1 of #43 (the usage page), steps 1-2 of #34 (projects, memory), #70 (theme in Settings), #85 (accounts made by an admin), #72 (usage bars and a limit per model), #90 (models as rows), #88 (Logs at `/logs`), #87 (server logs), #101 (CI: no Claude review, manual deploy).
- **Next:** #89 (Users; plan in `docs/superpowers/plans/`), then #38, #34 step 3 (needs #38), #43 step 2 (Auto), #71 (files).
- **Blocked:** #41 needs #38 and its own domain. Premium #39/#40/#42/#44 wait behind #45.

## Open tasks

Passed locally with the mock, not on the deployed site:
- Two accounts cannot see or reach each other's chats. Needs a second account, so open sign-ups and Turnstile keys.
- After a default switch, an open chat uses the new model on its next message.
- An image and a PDF get an answer, and deleting the chat leaves nothing in R2. `toMarkdown` has no local simulation.
- An alert from a forced failure reaches a real webhook. Real 410 and 429 were only imitated.
- Closing sign-ups from the admin site. No restore drill: there is no staging.
- A real gateway, token and model ID (also `openai/...`, which needs credits) on the Connection page (#79): "Workers AI Read" is enough, and `explainProbe` names the right value (codes 2001/7003 lack a doc).
- One person of each admin role signs in and sees only their pages.
- A web search by a real model of OpenAI (#81): the fee in the usage, the sources, and Stop during a search.
- Titles, edits, reasoning and project memory from a real model: the mock has written all of them.
- A guest keeps their chats after a real Google or GitHub sign-in (#57); only a stubbed GitHub was tried.
- #70/#85/#87/#88/#90 merged, not deployed: the checks below await the site.
- #87 on the deployed site: real chat turn and failed login rows, and the daily `logs.cleaned`; only local so far.

Other:
- Only gpt-oss-120b answers chats (Gemma is not enabled; DeepSeek and GLM need Workers Paid or gateway credits), so
  Auto (#43 step 2) has nothing to route between yet. The usage bars and per-model limits (#72) have only counted mock answers.
- Production was deployed locally; GitHub deploy fails: token lacks D1 Edit (error 7500). "Deploy production" deploys master at once, no test gate (#101).

## Waiting for the owner

- Say whether the chat needs a second "Sign in" button at the top right.
- Approve the Vietnamese texts in `apps/chat/src/locales/vi.ts` (#31 terms and privacy, #70 Settings, #79 and #81 who receives chats, #85 sign-in and privacy, #72 usage, the agent and project texts of
  #37/#34, and the four `agentTemplates`), in both languages.
- `ALERT_WEBHOOK_URL` for production (`pnpm --filter api run set-alert-webhook`), Turnstile keys, a second chat account, the contact in `apps/chat/src/lib/operator.ts`, a restore drill decision, and logs off in the AI Gateway settings (the privacy page says prompts are not logged).
- D1 Edit on `CLOUDFLARE_API_TOKEN`, new Google and GitHub client secrets (the first were pasted into a chat). #85 shows those buttons.

## Decisions that are easy to undo by mistake

- The token key comes from `BETTER_AUTH_SECRET`; there is no `CONNECTION_KEY`. `ai_connection` has one row whose
  version only grows: never delete it. A token that cannot be read stops chats and never falls back to the environment.
- Reload, reconnect and other tabs all ask the server for the running answer and replay it from its first chunk. Never
  append another tab's live chunks: that loses or repeats text.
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
