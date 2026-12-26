# Chatbot AI

A multi-user AI chat application with an admin dashboard for model switching.

## Quick Start

### Prerequisites
- Docker and Docker Compose
- For local development (without Docker): Node 20+, npm

### Local Development with Docker

```bash
docker compose up
```

This will start:
- Chat app: http://localhost:5173
- Admin app: http://localhost:5174
- API: http://localhost:8787/api/health

### Local Development without Docker

```bash
npm install
npm run dev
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

### Available Commands

```bash
npm run lint       # Run linter
npm run typecheck  # Type check
npm run test       # Run tests
npm run build      # Build all apps
npm run dev        # Start development servers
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
npm run deploy:staging
```

### Production

```bash
npm run deploy:production
```

Requires Cloudflare Access configuration for both chat and admin applications.
