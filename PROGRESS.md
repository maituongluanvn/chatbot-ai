# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M1 Streaming chat, code complete and merged (#9). Not done until it is checked on staging.
- **Branch:** none in progress. Start the next one from master.
- **Next step:** Set up staging and check M1's "Done when" there.
- **Blocked by:** staging does not exist yet (see "Waiting for the owner"). The owner's Mac defaults to Node 20; run
  checks with `docker compose exec dev pnpm run ...`, or switch to Node 24 and reinstall node_modules.

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | done | #2 |
| M1 Streaming chat | in progress | #6, #9 (merged; staging check open) |
| M2 Accounts and chat list | not started | |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

- M1 "Done when": reloading during a long answer was seen to pass in Docker (tests/e2e/chat.spec.ts), not on staging.
- No real model has answered yet: every check used the mock. `getModel()` now supports the binding and the REST API,
  but nothing passes the root `.env` to the local Worker, so credentials there have no effect.
- CI `deploy-staging` runs `pnpm run deploy:staging`, which the root package.json does not define, and no step
  applies D1 migrations remotely.
- Drop the unused D1 `messages` table once no deployed code writes to it.
- The admin Worker forwards /api/* to the public API without verifying Access; AdminApi does not exist yet (M3).

## Waiting for the owner

- Staging: real D1 IDs, Access team domain and audience for `wrangler.jsonc`, and an AI Gateway named
  `chatbot-ai-staging` (or another name in `AI_GATEWAY_ID`).
- Confirm the default model, `@cf/deepseek-ai/deepseek-v4.1-flash-1017`, in `apps/api/src/models.ts`.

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
- 2026-12-26: Sign-in uses Google and GitHub, with no passwords. Not yet confirmed by
  the owner.
- 2026-12-26: Project memory stays in plain files in this repository, with a session-start check, not in
  a memory server such as ai-memory. One person uses one agent here, so a server adds upkeep and no gain.
