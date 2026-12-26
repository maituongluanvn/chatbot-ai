# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M0 Foundation, in progress
- **Branch:** claude/m0-foundation
- **Next step:** finish the open tasks below, starting with AdminApi
- **Blocked by:** nothing

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | in progress | #2 |
| M1 Streaming chat | not started | |
| M2 Accounts and chat list | not started | |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

Unfinished work in the current milestone, and failing or skipped checks.

- AdminApi entrypoint in apps/api. Until then the admin Worker is bound to the public app.
- The admin Worker does not verify Access yet. The Access check in apps/api skips itself
  when TEAM_DOMAIN is missing; a deployed Worker must fail closed instead.
- getModel returns the mock even when all three gateway settings are set
- Tests for Access: valid, expired, wrong-audience and missing token
- D1 migration setup; DESIGN.md tokens in packages/ui; the /styles page; streaming a mock
  answer from the test prompt
- Staging deploy: the `deploy-staging` job runs on every push to master and will fail. It
  needs a root deploy:staging script, real D1 IDs and hostnames, and Cloudflare secrets.

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

- 2026-12-26: pnpm everywhere, including Docker, as CLAUDE.md says. The version comes only
  from packageManager in package.json. This replaces the earlier switch to npm.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs
  no public address.
- 2026-12-26: Claude reviews pull requests in its own workflow, claude-code-review.yml,
  using the job's GITHUB_TOKEN so that it can comment but never push.
- 2026-12-26: Sign-in uses Google and GitHub, with no passwords. Not yet confirmed by
  the owner.
