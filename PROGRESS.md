# Progress

Loaded into every session: keep it under 60 lines and 5,000 bytes. Replace old text; git holds the history.
Other settled choices and their reasons are in `docs/decisions.md`.

## Now

- **Built:** M0 to M9, step 1 of #31 (languages, chat app), #37 (custom agents, with templates, duplicate and
  starters), step 1 of #34 (projects), #57, #59 and #61 (guest chat, 20 messages; sign-in hidden on the deployed Worker). #63 makes it public at `chatbot.mailuan.app`. Step 1 of #43 (the usage page) is in review. GitHub issues are the scope now.
- **Next:** #31 step 2 (texts of server errors), #34 step 2 (memory), #43 step 2 (Auto), then #38, one step per pull request.
- **Blocked:** #41 needs #38 finished, and the public launch.

## Open tasks

Passed locally with the mock model, not yet seen on the deployed site:
- Two accounts cannot see or reach each other's chats. Needs a second account, so open sign-ups and Turnstile keys.
- After a default switch on the admin site, an open chat uses the new model on its next message.
- An image and a PDF get an answer, and deleting the chat leaves nothing in R2. `toMarkdown` has no local simulation.
- An alert from a forced failure reaches a real webhook. Real 410 and 429 answers were only imitated.
- Closing sign-ups from the admin site. No restore drill yet: there is no staging.
- A real gateway and token on the Connection page: "Workers AI Read" is enough, the model list loads, and
  `explainProbe` in `connection.ts` names the right value (codes 2001 and 7003 are not in a doc).
- One person of each admin role signs in and sees only their pages.
- Titles, edits and reasoning from a real model. The mock wrote all of them so far.
- A guest keeps their chats after a real Google or GitHub sign-in (#57); only a stubbed GitHub was tried.

Other:
- Only gpt-oss-120b has answered chats. Gemma passed its test but is not enabled, and no image model is. DeepSeek and
  GLM need the Workers Paid plan or AI Gateway credits, so Auto (#43 step 2) has nothing to route between yet. The usage
  page has only added up mock answers.
- Production was deployed from a local machine. The GitHub deploy workflow has not been tried.
- On a Mac, `wrangler dev` in Docker can restart in bursts and fail tests at random. Source in a Docker volume avoids it.
- "a chat with 200 messages scrolls" fails on a Mac with a p90 frame near 117 ms, on master too. Not checked in CI yet.

## Waiting for the owner

- Approve the Vietnamese texts in `apps/chat/src/locales/vi.ts`, above all terms and privacy (#31), and the agent
  and project texts (#37, #34), where "agent" is "trợ lý riêng" and "project" is "dự án". Also the four agent
  templates in `agentTemplates`, in both languages.
- `ALERT_WEBHOOK_URL` for production: `pnpm --filter api run set-alert-webhook`.
- Turnstile keys, a second chat account, the contact in `apps/chat/src/lib/operator.ts`, a restore drill decision.
- Logs off in the AI Gateway settings. The privacy page says that prompts are not logged.
- GitHub secrets `CLOUDFLARE_API_TOKEN`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`.
- New Google and GitHub client secrets, because the first ones were pasted into a chat.

## Decisions that are easy to undo by mistake

- The token key comes from `BETTER_AUTH_SECRET`; there is no `CONNECTION_KEY`. `ai_connection` has one row whose
  version only grows: never delete it. A token that cannot be read stops chats and never falls back to the environment.
- Reload, reconnect and other tabs all ask the server for the running answer and replay it from its first chunk. Never
  append another tab's live chunks: that loses or repeats text.
- `conversations.user_id` has no foreign key: a cascade would skip clearing the Durable Object.
- A project's instructions live only in its `ProjectStore` Durable Object. `clear()` leaves a "cleared" mark that
  refuses later writes; never remove it, or an edit racing a delete leaves text that nothing deletes.
- Quotas: check and reserve in one `INSERT ... SELECT ... WHERE`, keyed `conversation:request`, before the message is
  saved. Never read a total and write after, not even in one `batch()`.
- Admin rules are conditions in the SQL of the write, and the audit row depends on `changes()`.
- Guests: the limit is in the reservation `INSERT`; `moveGuest` deletes the guest, so keep `disableDeleteAnonymousUser`.
- Only the Better Auth routes in `AUTH_ROUTES` are open. A new feature adds its own.
- One deployed environment, production. "Staging" means the deployed site. Merging does not deploy.
