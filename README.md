# Chatbot AI

A multi-user AI chat application with an admin dashboard for model switching.

## Quick Start

### Prerequisites
- Docker and Docker Compose
- For local development (without Docker): Node 24 and pnpm (through Corepack)

### Local Development with Docker

```bash
docker compose up --build
```

This will start:
- Chat app: http://localhost:5173
- Admin app: http://localhost:5174
- API: http://localhost:8787/api/health
- Built admin Worker: http://localhost:8788 (used by the CSP e2e test)

### Local Development without Docker

```bash
corepack enable
pnpm install
pnpm run dev
```

Then navigate to:
- Chat: http://localhost:5173
- Admin: http://localhost:5174

### Environment Variables

Copy `.env.example` to `.env` to configure:

```bash
cp .env.example .env
```

Leave blank for local development with the mock model. To use a real one, either connect it on the admin site
(see "Connecting an AI Gateway") or set all three:
- `AI_ACCOUNT_ID` - Cloudflare AI Gateway account ID
- `AI_API_TOKEN` - Cloudflare AI Gateway token
- `AI_GATEWAY_ID` - Cloudflare AI Gateway ID

Restart the dev servers after you change these (`docker compose restart dev` with Docker). Chats
then use a real model and are billed to that account. Clear them and restart before
`pnpm run e2e`, which must run on the mock. For the same reason, remove a connection that you saved on the
local admin site.

### Signing in locally

With an empty `.env` there is no Google or GitHub app to sign in with. Add a signed-in user to the
local database instead:

```bash
docker compose exec dev pnpm --filter api run db:seed-sessions
```

It prints a cookie, `better-auth.session_token=...`. Add it for `http://localhost:5173` in the
browser's developer tools (Application, then Cookies) and reload.

To use real sign-in, create an OAuth app, set its ID and secret in `.env`, and restart. The redirect
URLs are `http://localhost:5173/api/auth/callback/google` and `.../callback/github`.

### The admin site

Open `http://localhost:5174` and sign in as `admin` with the password `adminadmin`. To use another
password locally, set `ADMIN_PASSWORD` in `.env` and restart.

A deployed site refuses `adminadmin` and any password shorter than 16 characters. Set its password with
the command below, which asks for it without showing it. Run it again to change the password: that also
signs everyone out.

```bash
pnpm --filter api run set-admin-password
```

`admin` is the built-in owner. Add other people on the Team page, with one of four roles: Owner, Admin, Support or
Viewer. The site shows their password once, so copy it then. What each role can do is `PERMISSIONS` in
`packages/shared/src/admin.ts`.

### Connecting an AI Gateway

On the admin site, open Connection. "This Cloudflare account" needs a gateway ID and a model ID, and works on the
deployed site. "API token" works everywhere, with an account ID, a gateway ID, a model ID and a token that has one
permission, Workers AI Read. The page tests that model through the gateway. When it answers, the page saves the values
and makes the model the default; otherwise nothing changes. A model that is not on the Models page yet is added with the
context size and prices of Cloudflare's list. A model of another company, such as `openai/gpt-6.2-sol`, needs AI Gateway
credits in that account, or the company's own key stored on the gateway (Provider Keys). With an API
token, the site calls `openai/...` models at `https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1/responses`.
A saved connection wins over the `AI_*` values of the deployment, from the next message on.

The token is stored encrypted in D1. The key is made from `BETTER_AUTH_SECRET`, so there is nothing more to set up.

To try the page without an account, enter the account ID `00000000000000000000000000000000`, any gateway ID and any token
of 20 characters or more on a local site. It reaches the mock model.

### Web search

Models of OpenAI that are marked "Uses tools" can search the web when the connection is an API token. "Web searches in one
answer" on the Settings page is the limit, and 0 turns it off. OpenAI charges 10 dollars for 1,000 searches, plus the
tokens of the pages. On a local site, the mock of such a model searches when a message contains "news".

### Alerts and limits

The admin site has the daily limits for messages, tokens and cost, and shows usage by day, model and user. To receive
alerts, create a Slack or Discord webhook and set its address, which is a secret:

```bash
pnpm --filter api run set-alert-webhook
```

What to do when something breaks is in [docs/runbook.md](docs/runbook.md). How to open the site to everyone is in
[docs/launch.md](docs/launch.md). New accounts are closed until an admin opens them in Settings, locally too; the
sessions that the tests use do not need that.

### Available Commands

```bash
pnpm run lint       # Run linter
pnpm run typecheck  # Type check
pnpm run test       # Run tests
pnpm run build      # Build all apps
pnpm run dev        # Start development servers
```

## Architecture

- **monorepo**: Turborepo with pnpm workspaces
- **apps/api**: Hono Worker serving chat build and APIs
- **apps/chat**: Vue 3 chat application
- **apps/admin**: Vue 3 admin dashboard
- **packages/ui**: Shared Vue components and Tailwind tokens
- **packages/shared**: Shared Zod schemas and types
- **packages/db**: Drizzle ORM database schema
- **packages/config**: Shared TypeScript and Biome configs

## Deployment

There is one deployed environment, production. Merging does not deploy, and the tests never deploy. To deploy,
open the "Deploy production" workflow on GitHub and select "Run workflow" on master, or run this from an
up-to-date master. The workflow deploys `master` right away, without waiting for the tests, then checks
`/api/health`. The repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are needed.
The API token needs Workers Scripts Edit and D1 Edit (migrations run on deploy). `CF_ACCESS_CLIENT_ID`
and `CF_ACCESS_CLIENT_SECRET` are needed only while Cloudflare Access protects the chat site.

```bash
pnpm run deploy:production
```

Before the first deploy, set `APP_ORIGIN` in `apps/api/wrangler.jsonc` to the chat app's address and add
these secrets with `wrangler secret put <name> --env production` in `apps/api`: `BETTER_AUTH_SECRET`
(`openssl rand -base64 32`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID` and
`GITHUB_CLIENT_SECRET`. The OAuth redirect URLs are `<APP_ORIGIN>/api/auth/callback/google` and
`<APP_ORIGIN>/api/auth/callback/github`.

The chat site needs a Cloudflare Access application. The admin site does not use Access: set its password
as described in "The admin site", and its address as `ADMIN_ORIGIN` in `apps/api/wrangler.jsonc`.
