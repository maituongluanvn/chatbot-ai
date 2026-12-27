# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M1 Streaming chat. The code is merged (#9, #12); only its "Done when" check on staging is left.
- **Branch:** none. Start the next work from master.
- **Next step:** Get a first answer from a real model with AI Gateway credentials in `.env`. Then set up staging
  and check M1 there, before M2.
- **Blocked by:** both steps need values from the owner (see "Waiting for the owner").

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | done | #2 |
| M1 Streaming chat | in progress | #6, #7, #9, #12 (merged) |
| M2 Accounts and chat list | not started | |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

- M1 "Done when": reloading during a long answer was seen to pass in Docker (tests/e2e/chat.spec.ts), not on staging.
- No real model has answered yet: every check used the mock. If one fails, `chat.turn.failed` in the dev log gives
  the missing setting or the HTTP status.
- `pnpm run deploy:staging` applies the D1 migrations and deploys the API, but has only been dry-run. It fails until
  the real IDs are in `wrangler.jsonc`. The CI smoke test still calls a placeholder hostname.
- CI on master is red only in `deploy-staging`, because `CLOUDFLARE_API_TOKEN` is not set. The test and Playwright
  jobs pass, so check which job failed before treating it as a code problem.
- The staging deploy leaves out the admin app on purpose, until its Worker verifies Access.
- Drop the unused D1 `messages` table once no deployed code writes to it.
- The admin Worker forwards /api/* to the public API without verifying Access; AdminApi does not exist yet (M3).

## Waiting for the owner

- `AI_ACCOUNT_ID`, `AI_API_TOKEN` and `AI_GATEWAY_ID` in the local `.env`, to try a real model.
- The staging hostname, and the `CLOUDFLARE_API_TOKEN` and `CF_ACCESS_TOKEN` secrets in GitHub. Neither was set on
  2026-12-27.
- Staging: real D1 IDs, Access team domain and audience for `wrangler.jsonc`, and an AI Gateway named
  `chatbot-ai-staging` (or another name in `AI_GATEWAY_ID`).
- Confirm the default model, `@cf/deepseek-ai/deepseek-v4.1-flash-1017`, in `apps/api/src/models.ts`.
- Confirm sign-in with Google and GitHub only, before M2 starts.

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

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
