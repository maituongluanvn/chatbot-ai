---
name: cloudflare-stack
description: Known problems and required patterns for this project's Workers, Durable Objects, D1, R2, AI Gateway, Access, admin login, Better Auth and Docker setup. Use when writing, testing, debugging or deploying anything in apps/api, apps/admin/src or packages/db.
---

# Cloudflare stack notes

Checked on 26 December 2026. Versions move fast, so confirm against the docs when
something here does not match what you see, then correct this file.

## Models and AI Gateway

- Workers AI has no local simulation. Locally, `getModel()` uses a mock, or the AI
  Gateway REST API when the Worker has all three credentials. The `dev` script of
  apps/api passes the root `.env` only when the file exists, because `wrangler dev
  --env-file` stops on a missing file and that would break rule 12. A deployed Worker never uses the mock.
- `fallback` in `createAI` works only before the first output. After that, a failure
  must reach the user as an error.
- Retired models return HTTP 410. The pricing page can still list them, so check the
  model's own page and the Workers AI changelog.
- DeepSeek V4.1 Flash and GLM-5.3 allow 20 requests a minute for the whole account, or
  50 with prepaid AI Gateway credits.
- The Workers Free plan refuses some models with 403 and code 5035. `createAI` reports only `code: "auth"`; the number
  is in `error.data.internalCode` (agents 0.38).
- Without `maxOutputTokens`, Workers AI stops an answer at 256 tokens, reasoning included, with finish reason `length`.
- `generateText` with `instructions` gives the mock's `doGenerate` a `prompt` as a list of messages, not a string.
  Stringify it before matching, or a mock that looks for its own instructions never finds them.
- GLM-5.3 and Qwen 3.8 use their highest reasoning effort by default. Set it explicitly.

## Agents and Durable Objects

- `useAgentChat` is React-only. It coordinates resume and tab sync, so the Vue
  composable must do that work.
- Aborting in the browser does not stop the server turn. Cancel it explicitly, and pass
  `abortSignal` to `streamText`.
- `routeAgentRequest` needs the owner check in both `onBeforeConnect` and
  `onBeforeRequest`.
- `AIChatAgent` does not send the saved messages on connect; load them from `get-messages`. By default it also lets
  a client replace or clear the transcript, so `client-frames.ts` allows only the frames this app uses.
- A SQLite row in a Durable Object holds up to 8 MB (agents 0.38), and longer messages are
  split across rows. Still store file IDs, never file content (rule 7).
- A Durable Object method is async through its stub even when the class returns a plain value, so always `await`
  it: `if (!store.addMemories(items))` is never true. The type error only shows when the result is compared.
- `agents/chat` and the `MessageType` enum import Node modules. In browser code, import
  only their types, as `chat-session.ts` does.

- `destroy()` stops the agent, which can reject the RPC call that asked for it with "destroyed" (agents 0.38). It
  happens with an idle agent in `wrangler dev`, not in Vitest. `finishDelete` asks a new instance what is left.

## Access

- Use hostname-based Access applications. Worker-level Access answers WebSocket upgrades
  with 403.
- `ctx.access` is missing in a Worker with static assets. Verify
  `Cf-Access-Jwt-Assertion` with `jose` instead.
- Only the chat hostname uses Access. The admin site has its own login (next section).

## Admin login

- `admin-session.ts` holds the login and `admin-accounts.ts` the people. The built-in owner `admin` is not in D1; everyone
  else is in `admin_accounts`. There is no link to the chat app's users: `user.role` gives no access to the admin site.
- `adminadmin` works only while `ENVIRONMENT` is `local`. Deployed, the password is the `ADMIN_PASSWORD` secret, and
  under 16 characters every admin route answers 500. Never weaken this check to make a deploy work.
- That password is a Worker secret, not a hash in D1, because the Workers Free plan allows 10 ms of CPU time for a request
  and a slow hash such as scrypt needs more. Do not move it to D1 on that plan.
  The others are SHA-256 in D1, which is safe only while the server makes them at random. Never let people choose one.
  The same holds for the chat accounts that an admin makes (#85).
- Better Auth limits `/sign-in/*` to 10 a minute, so e2e files run back to back can fail with 429. Wait a minute.
- The running dev stack applies a new D1 migration only at start: `docker compose exec dev pnpm --filter api run
  db:migrate:local`.
- When adding a column to `models` or a table that tests fill, clear it in `resetModels()` (`apps/api/src/test-admin.ts`); API tests share D1 state and leftovers break later tests. Account tests scan every table for a deleted user's IDs: a new table that names chats or projects needs a DELETE in `removalOf()` (`account.ts`).
- A new admin route goes below the session check in `admin-api.ts` with `needs(permission)`, into `ROUTES` in
  `admin-api.test.ts` and into `ACCESS` in `admin-roles.test.ts`.

## D1 and Better Auth

- D1 has no interactive transactions. Use `batch()`.
- D1 refuses a statement bound with more values than its highest `?N` ("Wrong number of parameter bindings"). A shared
  `bind(a, b)` helper breaks on a statement that uses only `?1`.
- A query takes at most 100 bound parameters. Split large inserts and `IN` lists.
- Better Auth checks a ban only when it creates a session, and its admin plugin serves `/api/auth/admin/*` on whichever
  app mounts the handler. `apps/api/src/index.ts` checks the ban on each request and hides those routes (rule 13).
- Generate the auth schema with `npx auth generate`, not `@better-auth/cli`. It loads `auth.ts` in Node, so `auth.ts`
  must not import modules that need `cloudflare:*` (the `agents` package does); pass such code in as an option.
- Better Auth's captcha plugin with `endpoints: ["/sign-in/*"]` also guards `/sign-in/anonymous` (1.7).

## Local development and Docker

- Run `wrangler dev --local`, or it may ask for a Cloudflare login.
- On a Mac, `wrangler dev` in Docker can restart in bursts and fail tests at random. Source in a Docker volume avoids it.
- Two Workers starting on one shared state folder can crash with `SQLITE_BUSY`. Only
  `apps/api` keeps local data.
- The Workers runtime needs glibc. Use a Debian image, not Alpine.
- Docker on Windows drives may miss file changes. Turn on `WATCH_POLLING`.
- After changing a schema in `packages/shared`, the admin app in the dev container can keep parsing API answers
  with the old module (new fields disappear); `docker compose restart dev` fixes it.
- Playwright browsers in Docker: `pnpm exec playwright install --with-deps` needs
  passwordless sudo/system-package access. The GitHub-hosted runner provides that, so
  keep browser installation in `.github/workflows/test.yml`; the dev container does
  not need browsers. Avoid adding a Playwright cache volume or installing them in the entrypoint.

## Tooling

- `vue-tsc` 3.4.4 fails with `ERR_PACKAGE_PATH_NOT_EXPORTED` on TypeScript 7. Stay on 6.
- `@cloudflare/vite-plugin` 2.x ignores `wrangler.jsonc`. This project uses
  `wrangler dev` and does not need the plugin.
- pnpm 12 stops with ERR_PNPM_IGNORED_BUILDS when a package has an unapproved install
  script. Add it to `allowBuilds` in `pnpm-workspace.yaml`; `.npmrc` and `.pnpmrc` are not
  read for this.
- Vitest 5 / Vite 8 on this repo needs Node 24+ and the rolldown native optional package.
  On Node 20, `pnpm run test`/`build` can fail at startup with "Cannot find native binding".
- A new named volume in `docker-compose.yml` is owned by root, so the container's `node`
  user gets EACCES. Create the folder in the Dockerfile as `node` first.
- In `@cloudflare/vitest-plugin` 1.13 tests, `vi.spyOn(console, ...)` has no effect and `vi.mock("./models")` did not
  reach the import inside `chat-agent.ts`. Replace a field on the instance with `runInDurableObject` instead, as
  `withAgent` in `apps/api/src/test-chat.ts` does.
