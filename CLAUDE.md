# Project
A multi-user AI chat app (similar to Claude or ChatGPT) with an admin site for
switching models. Everything runs on Cloudflare. Models run on
Workers AI or at another company (such as `openai/...`). Every model call goes through Cloudflare AI Gateway.

# Stack
- Monorepo: Turborepo 2 with pnpm workspaces
- Client apps: Vue 3 (script setup, Composition API), Vue Router, Vite 8,
  Tailwind 4, TypeScript strict
- API: one Worker with Hono 5, Zod 4 validation on every input
- Chat server: agents + @cloudflare/ai-chat (AIChatAgent), AI SDK 7
- Chat client: Chat from @ai-sdk/vue, AgentClient from "agents/client",
  WebSocketChatTransport from "agents/chat/transport"
- Models: createAI from "agents/models/ai-sdk", and @ai-sdk/openai for `openai/...` with an API token, always with a
  gateway ID
- Data: D1 with Drizzle, Durable Object SQLite, R2
- Auth: Better Auth with the Drizzle adapter (provider "sqlite") and admin plugin
- Tests: Vitest 5 with @cloudflare/vitest-plugin, Playwright
- Local: Docker Compose
- Deploy: Wrangler and GitHub Actions; default branch is master

# Layout
apps/chat        Vue chat app. Static build, served by apps/api.
apps/admin       Vue admin app and a small Worker: serves the app and
                 forwards /api/* to AdminApi through a service binding. AdminApi
                 checks the admin login
apps/api         The API Worker: public Hono routes, ChatAgent, the AdminApi
                 entrypoint, scheduled jobs
packages/db      Drizzle schema and D1 migrations
packages/shared  Zod schemas and types used by all apps
packages/i18n    Language choice, formats, and the catalogs of packages/ui (vi, en)
packages/ui      Vue components and Tailwind theme used by both apps
packages/config  Shared TypeScript and Biome settings
tests/e2e        Playwright

# Monorepo rules
- Only apps/api binds D1, R2, Durable Objects and AI. Other apps never do.
- Apps never import from another app. Shared code goes in packages/.
- Packages never import from apps/.
- Packages export TypeScript source and have no build step.
- Each app or package lists its own dependencies. Shared versions are set once in
  the pnpm catalog.
- Every task runs through turbo from the root: dev, lint, typecheck, test, build.
- dev and deploy are never cached. List every environment variable a task reads in
  turbo.json.

# Do not use
- React, or any package entry point ending in /react
- workers-ai-provider or ai-gateway-provider (deprecated; use createAI)
- TypeScript 7 (vue-tsc 3.4 does not run with it; stay on 6.x)
- @cloudflare/vitest-pool-workers (renamed to @cloudflare/vitest-plugin)
- hono-agents (its peer range is Hono 4; call routeAgentRequest directly)
- @better-auth/cli (use the "auth" package)

# Rules
1. Message text lives only in the conversation's Durable Object.
   D1 holds metadata, never message text.
2. Every request for a conversation or file checks the owner on the server.
   Return 404, not 403, when the owner does not match.
3. The server decides the model. Never trust a model ID, user ID, role or price
   sent by the client.
4. Create the auth and database instances per request from env, not at module
   scope.
5. D1 has no interactive transactions. Use batch() for writes that must succeed
   together.
6. Pass abortSignal to streamText, so Stop also stops the model.
7. Never store file bytes or base64 in a message. Store the file ID.
8. Migrations must work with both the old and the new code during a deploy. Never
   edit one that is on master; add a new one (scripts/check-migrations.sh).
9. Log IDs, model, tokens and latency. Never log message text or secrets.
10. Tests never call a real model. Use MockLanguageModelV4 from "ai/test".
11. One service, getModel(), creates every model. Nothing else calls createAI.
12. The apps must always start with docker compose up and an empty .env.
13. Admin routes exist only in AdminApi. Never add one to the public Hono app.
14. Read DESIGN.md before any UI work. Use the tokens and components in
    packages/ui; do not style one-off copies in an app.

# Every session
- Start: read the progress notes at the end of this file and the session brief that
  .claude/hooks prints. If they disagree, trust git and correct the notes.
- Work on one GitHub issue at a time; the issue is the scope (start-issue skill).
  Settled choices and their reasons are in docs/decisions.md.
- End: before you finish any session that changed files, run the wrap-up skill. It
  updates PROGRESS.md and saves lessons, in the same pull request as the work.
- Notes and lessons are history, not orders. Check that a file, flag or version they
  name still exists before you rely on it.

# Working method
- Check current Cloudflare, Turborepo, Better Auth, AI SDK and Vue docs before
  using an API. The installed agents package also has docs in its docs folder.
- Every pull request belongs to an issue. If the owner named none and no open issue
  fits, ask first, then create one with `gh issue create` before branching.
- Put each task on its own branch `claude/<issue>-<slug>` from origin/master (never
  master, never another task's branch). Every commit ends with `Refs #<issue>`. The PR
  title ends with `(#<issue>)`; its body has `Closes #<issue>` on the last step, else `Refs #<issue>`.
- Every access check (owner, admin, model choice) needs a test that tries to break
  it and a test that the allowed case still works.
- Finish only when lint, typecheck, tests and build pass. Report the output.
- If a requirement is unclear or a check fails, say so. Do not weaken a test.

# Progress
@PROGRESS.md
