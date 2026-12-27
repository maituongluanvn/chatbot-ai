# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M8 Admin upgrade, code done. What is open in M2 to M8 are live checks, below and in `docs/launch.md`.
- **Next step:** The owner saves a real gateway URL and token on the deployed Connection page. `IS_PUBLIC` stays "false".
- **Blocked by:** that real gateway and token, for the M8 "Done when" check.

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | done | #2 |
| M1 Streaming chat | done | #6, #7, #9, #12 (merged) |
| M2 Accounts and chat list | in progress | #14 (merged) |
| M3 Admin and model switching | in progress | #17, #18, #19 (merged) |
| M4 Chat experience | done | #20 (merged) |
| M5 Files | in progress | #21 (merged, deployed) |
| M6 Limits and operations | in progress | #22 (merged) |
| M7 Public launch | in progress | #23, #24 (merged) |
| M8 Admin upgrade | in progress | #29 (merged), #30 |

## Open tasks

- M2 "Done when": still open. Production had only one account on 2026-12-27, so two accounts were not compared there. Seen
  to pass only locally, with seeded sessions.
- M3 "Done when": an open chat used a new default in Docker (tests/e2e/admin.spec.ts), with the mock model, not deployed.
- In chats only gpt-oss-120b has answered. Gemma passed its test on the admin site and is not enabled. DeepSeek and GLM
  need the Workers Paid plan or AI Gateway credits, says their docs page; the owner will upgrade later.
- Production was first deployed on 2026-12-27, from a local machine. Access sent every path and the WebSocket to its login.
  All five sign-in secrets are set. The GitHub deploy workflow has not been tried.
- The mock model wrote every title, edit and reasoning section so far. Check them with a real model on the deployed site.
- M5 "Done when": not checked on the deployed site. On 2026-12-27 it had no file at all, in D1 or R2.
- M6 "Done when": no alert has reached a real webhook. Real 410 and 429 answers of a model were only imitated.
- M7 "Done when": closing sign-ups was seen in Docker only. No restore drill was done, because there is no staging.
- M8 "Done when": seen with the mock only. With a real token, confirm that "Workers AI Read" is enough, that the model
  list loads, and that `explainProbe` in `connection.ts` names the right value (codes 2001 and 7003 are not in a doc).
- The API test "logs which setting is missing" sometimes sees two error logs instead of one. It failed twice in CI and
  once in 8 full local runs. The cause is not known.
- PDF text comes from `toMarkdown`, which has no local simulation. Only a mock ran, so check a real PDF when deployed.
- Only an image model can answer a chat with an image, and in production none is enabled yet (Gemma and Qwen can).
- On a Mac, `wrangler dev` in Docker can restart in bursts, and tests then fail at random. With the source in a Docker
  volume instead of the shared folder it did not restart at all. CI is not affected.

## Waiting for the owner

- For M8: a real gateway URL and token on the Connection page.
- `ALERT_WEBHOOK_URL` for production, for the M6 "Done when" check: `pnpm --filter api run set-alert-webhook`.
- A second account on the deployed chat site, for the M2 check. Since M7, joining needs open sign-ups and Turnstile keys.
- Turnstile keys, the contact in `apps/chat/src/lib/operator.ts`, and a decision about the restore drill.
- Logs off in the AI Gateway settings. The privacy page says that prompts are not logged.
- In GitHub: the `CLOUDFLARE_API_TOKEN`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` secrets.
- Replace the Google and GitHub client secrets, because the first ones were pasted into a chat.

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

- 2026-12-28: The owner wants no extra setup, so the key of the saved token is made from `BETTER_AUTH_SECRET`, not from
  `CONNECTION_KEY` as `docs/milestones/M8.md` says. The Connection page takes a gateway URL instead of two IDs.
- 2026-12-28: `ai_connection` always has one row and its version only grows. Do not delete the row: a test counts only for
  the version it ran with. A token that cannot be read stops chats; it never falls back to the environment.
- 2026-12-28: Account ID 32 zeros reaches the mock on a local Worker only, so browser tests can connect without a model.
- 2026-12-27: The admin site takes the AI Gateway token (issue #26). D1 holds it encrypted, with the key in a secret.
- 2026-12-28: The owner chose a new look for both apps, adapted from the DeepSeek design analysis. See `DESIGN.md`.
- 2026-12-27: Only the five Better Auth routes that the app uses are open (`AUTH_ROUTES`). A new feature must add its own.
- 2026-12-27: A deleted account's usage moves to the user "deleted", so the site's daily cost limit still counts it.
- 2026-12-27: Sign-ups are off until an admin opens them, and a deployed site also needs Turnstile keys for that.
- 2026-12-27: A turn is reserved before its message is saved, with the key `conversation:request`, so a refusal changes
  nothing. The framework can repeat a turn after a restart; it then finds its reservation and does not count twice.
- 2026-12-27: AI Gateway keeps no log of a call (`collectLog: false`), because its log holds prompts. Usage is in D1.
- 2026-12-27: A message holds a `data-file` part with the file's ID, and the server fills in the rest from D1. The
  content is added only when the model is called.
- 2026-12-27: A row in `files` exists before its objects in R2, and goes after them, so no object is ever untracked.
- 2026-12-27: The owner put off the live checks of M2, M3 and M5. Do the M2 check before anyone else uses the site.
- 2026-12-27: To edit or regenerate, the browser names a saved message and the server cuts the transcript. The browser
  never sends the history, and a refused request removes nothing.
- 2026-12-27: Markdown becomes Vue elements from a parsed tree, with no HTML string and no sanitizer to keep up to date.
- 2026-12-27: The owner wants a login page on the admin site: `admin` / `adminadmin` locally, and only a strong password when
  deployed. It replaces Access there. The chat site keeps Access. "No passwords" below is about the chat app.
- 2026-12-27: Admin rules are conditions in the SQL of the write itself, and the audit row depends on changes(). A check
  before the write is only for the message: D1 has no transaction around both.
- 2026-12-27: The default model is `@cf/openai/gpt-oss-120b` with Gemma as its fallback, because the Workers Free plan
  refuses DeepSeek V4.1 Flash, the earlier default. Other models start disabled, until a test passes.
- 2026-12-27: The owner wants one deployed environment, production, and no staging. Where a milestone says "staging",
  check it on the deployed site. Merging does not deploy; the workflow is started by hand.
- 2026-12-27: The address is `chat-staging.mailuan-aus.workers.dev`, because the owner does not want to buy a domain now.
  Protect it with a self-hosted Access application. The Worker's own "Access" tab blocks WebSockets.
- 2026-12-27: `conversations.user_id` has no foreign key: a cascade would skip clearing the Durable Object.
- 2026-12-27: Untitled chats show "New chat". Do not use the first message as the title: rule 1 keeps its text out of D1.
- 2026-12-26: Reload, reconnect and other tabs all use one path: ask the server for the running answer and replay it
  from its first chunk. Do not append other tabs' live chunks directly; that is how text gets lost or repeated.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs no public address.
- 2026-12-26: Sign-in uses Google and GitHub, with no passwords.
- 2026-12-26: Project memory stays in plain files in this repository, with a session-start check, not in
  a memory server such as ai-memory. One person uses one agent here, so a server adds upkeep and no gain.
