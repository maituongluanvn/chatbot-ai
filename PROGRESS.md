# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M0 Foundation, in progress  
- **Branch:** claude/m0-foundation
- **Next step:** Set up lint/typecheck tooling (Biome), get Docker working, run tests
- **Blocked by:** pnpm build script approval issue in development env

## Milestones

Status is one of: not started, in progress, in review, done. "Done" means the pull
request is merged and every "Done when" check in the milestone file was seen to pass.

| Milestone | Status | Pull request |
| --- | --- | --- |
| M0 Foundation | in progress | claude/m0-foundation |
| M1 Streaming chat | not started | |
| M2 Accounts and chat list | not started | |
| M3 Admin and model switching | not started | |
| M4 Chat experience | not started | |
| M5 Files | not started | |
| M6 Limits and operations | not started | |
| M7 Public launch | not started | |

## Open tasks

Unfinished work in the current milestone, and failing or skipped checks.

- Install Biome linter for apps
- Run lint, typecheck, test via turbo (currently 0 tasks execute)
- Build with wrangler for Worker apps
- Get Playwright e2e tests running in Docker
- Ensure fresh clone can docker compose up and start both apps
- Create D1 migration setup
- Implement AdminApi worker entrypoint in apps/admin
- Write tests for Access JWT verification
- Confirm staging deploy path works

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

- 2026-12-26: Use npm instead of pnpm for local dev due to build script approval
  issues in pnpm 12. Docker will use npm --legacy-peer-deps.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs
  no public address.
- 2026-12-26: Claude reviews pull requests in its own workflow, claude-code-review.yml,
  using the job's GITHUB_TOKEN so that it can comment but never push.
- 2026-12-26: Sign-in uses Google and GitHub, with no passwords. Not yet confirmed by
  the owner.
