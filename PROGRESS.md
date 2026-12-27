# Progress

Loaded into every Claude Code session. Keep it under 100 lines: replace old text
instead of adding to it. Git history holds the details.

## Now

- **Milestone:** M2 Accounts and chat list. The code is done; its "Done when" check needs the deployed site, like M1's.
- **Branch:** none open once the default model change is merged.
- **Next step:** Deploy master, then check M1 and M2 on the deployed site, before M3.
- **Blocked by:** the owner's approval to deploy, then their two accounts for the M2 check.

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

- M1 "Done when": reloading during a long answer was seen to pass in Docker (tests/e2e/chat.spec.ts), not on the deployed site.
- M2 "Done when": two real accounts on the deployed site cannot reach each other's chats. Seen to pass only locally, with seeded
  sessions. The owner reached a chat on the deployed site on 2026-12-27, so sign-in works with at least one provider.
- No real model has answered in the app yet. `getModel()` streamed a full answer from a local Worker on 2026-12-27. If a
  turn fails, `chat.turn.failed` in the log gives the missing setting, or the HTTP status and Cloudflare's error code.
- M3 lists deepseek-v4.1-flash-1214 and glm-5.3. The account's Free plan refuses glm-5.3 and deepseek-v4.1-flash-1017
  (code 5035), and 1214 is untested. Try each model before offering it.
- Production was first deployed on 2026-12-27, from a local machine. Access sent every path and the WebSocket to its login.
  All five sign-in secrets are set. The GitHub deploy workflow has not been tried.
- The deploy leaves out the admin app on purpose, until its Worker verifies Access.
- axe is not installed, so no accessibility scan was run on the M2 screens (M4 adds it).
- The admin Worker forwards /api/* to the public API without verifying Access; AdminApi does not exist yet (M3).
- Production has no R2 bucket yet. Before M5, turn on R2 in the account, create a bucket and add the binding.

## Waiting for the owner

- `AI_ACCOUNT_ID`, `AI_API_TOKEN` and `AI_GATEWAY_ID` in the local `.env`, to try a real model.
- In GitHub: the `CLOUDFLARE_API_TOKEN`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` secrets.
- Replace the Google and GitHub client secrets, because the first ones were pasted into a chat.

## Decisions

Choices that are not in CLAUDE.md or DESIGN.md, newest first, with the reason.

- 2026-12-27: The default model is `@cf/openai/gpt-oss-120b`, because the account is on the Workers Free plan, which
  refuses the earlier default, DeepSeek V4.1 Flash.
- 2026-12-27: The owner wants one deployed environment, production, and no staging. Where a milestone says "staging",
  check it on the deployed site. Merging does not deploy; the workflow is started by hand.
- 2026-12-27: The address is `chat-staging.mailuan-aus.workers.dev`, because the owner does not want to buy a domain now.
  Protect it with a self-hosted Access application. The Worker's own "Access" tab blocks WebSockets.
- 2026-12-27: The owner allowed M2 to start before M1 passed on a deployed site. This was a one-time exception.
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
