# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M2 Accounts and chat list. The code is done; its "Done when" check needs staging, like M1's.
- **Branch:** claude/staging-setup, for the staging configuration.
- **Next step:** Get a first answer from a real model with AI Gateway credentials in `.env`. Then set up staging
  and check M1 and M2 there, before M3.
- **Blocked by:** both steps need values from the owner (see "Waiting for the owner").

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | done | #2 |
| M1 Streaming chat | in progress | #6, #7, #9, #12 (merged) |
| M2 Accounts and chat list | in progress | #14 (merged) |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

- M1 "Done when": reloading during a long answer was seen to pass in Docker (tests/e2e/chat.spec.ts), not on staging.
- M2 "Done when": two real accounts on staging cannot reach each other's chats. Seen to pass only locally, with seeded
  sessions. No real Google or GitHub sign-in has been tried yet.
- No real model has answered yet: every check used the mock. If one fails, `chat.turn.failed` in the dev log gives
  the missing setting or the HTTP status.
- `pnpm run deploy:staging` applies the D1 migrations and deploys the API, but has only been dry-run. It fails until
  the real IDs are in `wrangler.jsonc`. The CI smoke test still calls a placeholder hostname.
- CI on master is red only in `deploy-staging`, because `CLOUDFLARE_API_TOKEN` is not set. The test and Playwright
  jobs pass, so check which job failed before treating it as a code problem.
- The staging deploy leaves out the admin app on purpose, until its Worker verifies Access.
- axe is not installed, so no accessibility scan was run on the M2 screens (M4 adds it).
- The admin Worker forwards /api/* to the public API without verifying Access; AdminApi does not exist yet (M3).
- Staging has its D1 database but no R2 bucket. Before M5, turn on R2 in the account, create `chatbot-ai-staging` and
  add the binding back in `wrangler.jsonc`.

## Waiting for the owner

- `AI_ACCOUNT_ID`, `AI_API_TOKEN` and `AI_GATEWAY_ID` in the local `.env`, to try a real model.
- The account's workers.dev subdomain, for `APP_ORIGIN` and the smoke test. Staging is `chat-staging.<it>.workers.dev`.
- In GitHub: the `CLOUDFLARE_API_TOKEN`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` secrets.
- Staging: the Access team domain and audience for `wrangler.jsonc`, and an AI Gateway named
  `chatbot-ai-staging` (or another name in `AI_GATEWAY_ID`).
- Confirm the default model, `@cf/deepseek-ai/deepseek-v4.1-flash-1017`, in `apps/api/src/models.ts`.
- Staging sign-in: a Google and a GitHub OAuth app, and the secrets listed under "Staging" in README.md.

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

- 2026-12-27: Staging uses a free workers.dev address, because the owner does not want to buy a domain now. Protect it with
  a self-hosted Access application for that hostname. The Worker's own "Access" tab blocks WebSockets.
- 2026-12-27: The owner allowed M2 to start before M1 passed on staging. This was a one-time exception.
- 2026-12-27: `conversations.user_id` has no foreign key: a cascade would skip clearing the Durable Object.
- 2026-12-27: Untitled chats show "New chat". Do not use the first message as the title: rule 1 keeps its text out of D1.
- 2026-12-26: Reload, reconnect and other tabs all use one path: ask the server for the running answer and replay it
  from its first chunk. Do not append other tabs' live chunks directly; that is how text gets lost or repeated.
- 2026-12-26: `Chat` from @ai-sdk/vue is used as CLAUDE.md says, although 4.0.210 marks it deprecated for `useChat`.
- 2026-12-26: pnpm everywhere, including Docker, as CLAUDE.md says. The version comes only
  from packageManager in package.json. This replaces the earlier switch to npm.
- 2026-12-26: Keep e2e assertions aligned with the current chat entry flow (`Start New Chat`) instead of expecting composer controls on `/`.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs
  no public address.
- 2026-12-26: Claude reviews pull requests in its own workflow, claude-code-review.yml,
  using the job's GITHUB_TOKEN so that it can comment but never push.
  Mentioning `@claude` in a pull request (claude.yml) has the same limits.
- 2026-12-26: Sign-in uses Google and GitHub, with no passwords.
- 2026-12-26: Project memory stays in plain files in this repository, with a session-start check, not in
  a memory server such as ai-memory. One person uses one agent here, so a server adds upkeep and no gain.
