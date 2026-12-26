# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M1 Streaming chat, in review
- **Branch:** claude/m1-streaming-chat
- **Next step:** Finish remaining PR #6 review findings: move message text out of D1 to a Durable Object/AIChatAgent flow.
- **Blocked by:** Local Node is v20.18.1; workspace requires >=24 and vitest/build currently fail with rolldown native-binding errors in this environment.

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | done | #2 |
| M1 Streaming chat | in review | #6 |
| M2 Accounts and chat list | not started | |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

- PR #6: Some Copilot comments are still open for architecture-level work (AIChatAgent + Durable Object message storage and resume protocol).
- `pnpm run test` fails in this environment with rolldown native-binding startup errors under Node 20.
- `pnpm run build` was not rerun this session after code changes because the same rolldown native-binding issue is still blocking test runner startup.

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

- 2026-12-26: pnpm everywhere, including Docker, as CLAUDE.md says. The version comes only
  from packageManager in package.json. This replaces the earlier switch to npm.
- 2026-12-26: Keep e2e assertions aligned with the current chat entry flow (`Start New Chat`) instead of expecting composer controls on `/`.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs
  no public address.
- 2026-12-26: Claude reviews pull requests in its own workflow, claude-code-review.yml,
  using the job's GITHUB_TOKEN so that it can comment but never push.
- 2026-12-26: Sign-in uses Google and GitHub, with no passwords. Not yet confirmed by
  the owner.
