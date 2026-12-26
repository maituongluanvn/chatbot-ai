# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M1 Streaming chat. PR #6 is merged, but M1 is not done: chat runs over plain HTTP, not the
  Durable Object design in docs/milestones/M1.md.
- **Branch:** claude/fix-chat-reliability (bug fixes on top of #6, no pull request yet)
- **Next step:** Make ChatAgent extend AIChatAgent and move message text out of D1 (rule 1), before M2.
- **Blocked by:** nothing in the code. The owner's Mac defaults to Node 20; run checks with
  `docker compose exec dev pnpm run ...`, or switch to Node 24 and reinstall node_modules.

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | done | #2 |
| M1 Streaming chat | in progress | #6 (merged, incomplete) |
| M2 Accounts and chat list | not started | |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

- M1: message text is still in `messages.metadata` in D1 (breaks rule 1). Missing: AIChatAgent, resume after
  reload, tab sync, context trimming.
- `getModel()` returns the mock even when all three AI Gateway credentials are set.
- CI `deploy-staging` runs `pnpm run deploy:staging`, which the root package.json does not define. The staging
  IDs in `wrangler.jsonc` are placeholders, and no step applies D1 migrations remotely.
- The admin Worker forwards /api/* to the public API without verifying Access; AdminApi does not exist yet (M3).

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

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
