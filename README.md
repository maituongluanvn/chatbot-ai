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

Leave blank for local development with mock model, or set all three for AI Gateway:
- `AI_ACCOUNT_ID` - Cloudflare AI Gateway account ID
- `AI_API_TOKEN` - Cloudflare AI Gateway token
- `AI_GATEWAY_ID` - Cloudflare AI Gateway ID

Restart the dev servers after you change these (`docker compose restart dev` with Docker). Chats
then use a real model and are billed to that account. Clear them and restart before
`pnpm run e2e`, which must run on the mock.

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

### Staging

```bash
pnpm run deploy:staging
```

### Production

```bash
pnpm run deploy:production
```

Requires Cloudflare Access configuration for both chat and admin applications.
