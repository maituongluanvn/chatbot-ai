# Server logs on the Logs page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the server's JSON log events in D1 (`server_logs`) and show them, with level/event/request/time filters, on the admin Logs page next to the change history.

**Architecture:** Every `log()` call that has the Worker env also inserts an allowlisted row into `server_logs`; a new AdminApi route reads it and a daily cron job removes rows older than 30 days. The Logs page gets two tabs; "Server logs" calls the new route.

**Tech Stack:** Hono, Zod 4, D1 with Drizzle, Vue 3, Tailwind 4, Vitest 5 with @cloudflare/vitest-plugin, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-01-server-logs-design.md`

## Global Constraints

- Logs hold IDs, model, tokens, latency, status and error names only — never chat message text or secrets (CLAUDE.md rule 9). Unknown fields are dropped at the write boundary.
- A failed log write never fails the request or job that logged it.
- Admin routes exist only in AdminApi (rule 13); `GET /api/admin/logs` needs `audit.view` (owner + admin).
- Retention is 30 days, cleaned by the existing daily cron.
- The migration only adds a table (`0014_server_logs.sql`); `scripts/check-migrations.sh` must pass.
- Logs page stays English only; use `DESIGN.md` tokens and `packages/ui` components (no hex, no Tailwind palette, no `dark:`), status never by colour alone.
- Every task ends with `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and a commit ending `Refs #87`.
- Run `docker compose exec dev pnpm --filter api run db:migrate:local` and restart `dev` after changing shared schemas before e2e tests.

## Review Focus

1. A log write fails (D1 down or limit reached) while a request, chat turn or cron job logs: the caller still returns or finishes.
2. A log call receives message text, a token or another secret: nothing of it lands in `server_logs`.
3. Filters change or "Show more" is pressed while an earlier answer is in flight: the list never mixes answers from two filters.
4. Support or viewer opens `/logs` or calls `/api/admin/logs`: refused (403); owner and admin allowed.
5. A long event name, request ID or field value at 390px: wraps and never scrolls the page sideways.

---

### Task 1: Store an allowlisted log row in D1

**Files:**
- Create: `packages/db/migrations/0014_server_logs.sql`
- Modify: `packages/db/src/schema.ts` (add `serverLogs`, export in `schema`)
- Modify: `packages/shared/src/admin.ts` (add `LOG_LEVELS`, `LogLevel`)
- Modify: `apps/api/src/log.ts`
- Modify: `apps/api/src/test-admin.ts` (`resetModels` deletes `server_logs`)
- Test: `apps/api/src/log.test.ts`

**Interfaces:**
- Produces: table `server_logs` (`id`, `at`, `level`, `event`, `request_id`, `fields` as JSON text) with indexes on `at`, `request_id`, `(level, at)` and `(event, at)`.
- Produces: `log.ts`: `logTo(env: Pick<Env, "DB">, level: LogLevel, event: string, fields?: Fields, sink?: Sink): Promise<void>` (console through `sink`, default `log`, then D1) and `recordLog(env, level, event, fields?): Promise<void>` (D1 only, swallows any error).
- Produces: `LOG_LEVELS = ["info", "warn", "error"] as const`, `LogLevel`.
- Allowlist for stored fields: `conversationId`, `projectId`, `connectionRequestId`, `messageId`, `modelId`, `inputTokens`, `outputTokens`, `latencyMs`, `status`, `error`, `path`, `job`, `attempt`, `count`, `expired`, `finished`, `failed`, `checked`, `text`. `requestId` goes in the `request_id` column and is not repeated in `fields`.

- [ ] **Step 1: Add the migration and schema**

`packages/db/migrations/0014_server_logs.sql`:

```sql
-- Only adds a table, so the old code keeps working next to the new code (#87).
-- Server log events for the admin Logs page. IDs, model, tokens, latency and error names
-- only; never message text or secrets.
CREATE TABLE server_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  event TEXT NOT NULL,
  request_id TEXT,
  fields TEXT NOT NULL
);
CREATE INDEX idx_server_logs_at ON server_logs (at);
CREATE INDEX idx_server_logs_request ON server_logs (request_id);
CREATE INDEX idx_server_logs_level_at ON server_logs (level, at);
CREATE INDEX idx_server_logs_event_at ON server_logs (event, at);
```

Add to `packages/db/src/schema.ts` before `export const schema` and include `serverLogs` in it:

```ts
/** Server log events for the admin Logs page (rule 9: no message text or secrets). */
export const serverLogs = sqliteTable(
  "server_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
    level: text("level", { enum: ["info", "warn", "error"] }).notNull(),
    event: text("event").notNull(),
    requestId: text("request_id"),
    /** JSON object of allowlisted fields from log.ts. */
    fields: text("fields").notNull(),
  },
  (table) => [
    index("idx_server_logs_at").on(table.at),
    index("idx_server_logs_request").on(table.requestId),
    index("idx_server_logs_level_at").on(table.level, table.at),
    index("idx_server_logs_event_at").on(table.event, table.at),
  ],
);
```

In `packages/shared/src/admin.ts` near the audit schemas:

```ts
export const LOG_LEVELS = ["info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
```

In `apps/api/src/test-admin.ts` `resetModels`, add `"DELETE FROM server_logs"` to the batch list.

- [ ] **Step 2: Write the failing test**

`apps/api/src/log.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { log, logTo } from "./log";
import { resetModels } from "./test-admin";
import { env } from "./test-chat";

const rows = async () =>
  (
    await env.DB.prepare(
      "SELECT level, event, request_id, fields FROM server_logs ORDER BY id",
    ).all<{ level: string; event: string; request_id: string | null; fields: string }>()
  ).results;

beforeEach(resetModels);

describe("logTo", () => {
  it("logs to the console and stores only the allowlisted fields", async () => {
    const spy = vi.spyOn(log, "error");
    await logTo(env, "error", "chat.turn.failed", {
      requestId: "r1",
      conversationId: "c1",
      modelId: "m",
      inputTokens: 10,
      outputTokens: 5,
      latencyMs: 120,
      status: "error",
      error: "Error",
      message: "secret user text",
      token: "secret-token",
      prompt: "hello",
    });
    expect(spy).toHaveBeenCalledWith("chat.turn.failed", expect.objectContaining({ requestId: "r1" }));
    spy.mockRestore();
    const [row] = await rows();
    expect(row).toMatchObject({
      level: "error",
      event: "chat.turn.failed",
      request_id: "r1",
    });
    expect(JSON.parse(row?.fields ?? "{}")).toEqual({
      conversationId: "c1",
      modelId: "m",
      inputTokens: 10,
      outputTokens: 5,
      latencyMs: 120,
      status: "error",
      error: "Error",
    });
  });

  it("stores info and warn levels too, and an empty fields object", async () => {
    await logTo(env, "info", "usage.cleaned", { expired: 2 });
    await logTo(env, "warn", "admin.login.refused", { requestId: "r2" });
    expect(await rows()).toEqual([
      { level: "info", event: "usage.cleaned", request_id: null, fields: JSON.stringify({ expired: 2 }) },
      { level: "warn", event: "admin.login.refused", request_id: "r2", fields: "{}" },
    ]);
  });

  it("never fails its caller when the write fails", async () => {
    const broken = {
      DB: {
        prepare: () => {
          throw new Error("D1 is down");
        },
      },
    } as unknown as Pick<typeof env, "DB">;
    await expect(logTo(broken, "info", "test.event")).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm --filter api exec vitest run src/log.test.ts`
Expected: FAIL — `logTo` is not exported.

- [ ] **Step 4: Implement `log.ts`**

Keep the existing `log` object and add:

- `export type Fields = Record<string, unknown>`
- `type Sink = Partial<Record<LogLevel, (event: string, fields?: Fields) => void>>`
- `STORED_FIELDS` set with the allowlist from Interfaces.
- `recordLog(env, level, event, fields = {})`: build `stored` from `Object.entries(fields)` skipping `requestId` and keys outside `STORED_FIELDS`; `requestId` is `typeof fields.requestId === "string" ? fields.requestId : null`; insert with `env.DB.prepare("INSERT INTO server_logs (at, level, event, request_id, fields) VALUES (?, ?, ?, ?, ?)").bind(Date.now(), level, event, requestId, JSON.stringify(stored)).run()`; wrap the whole body in `try { ... } catch {}` so it never throws.
- `logTo(env, level, event, fields = {}, sink: Sink = log)`: `sink[level]?.(event, fields); await recordLog(env, level, event, fields);`.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm --filter api exec vitest run src/log.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/db/migrations/0014_server_logs.sql packages/db/src/schema.ts packages/shared/src/admin.ts apps/api/src/log.ts apps/api/src/test-admin.ts apps/api/src/log.test.ts
git commit -m "Store allowlisted server log rows in D1

Refs #87

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: Write every existing log call to `server_logs`

**Files:**
- Modify: `apps/api/src/index.ts`
- Modify: `apps/api/src/admin-api.ts`
- Modify: `apps/api/src/account.ts`
- Modify: `apps/api/src/conversations.ts`, `apps/api/src/projects.ts`, `apps/api/src/finish-each.ts`
- Modify: `apps/api/src/alerts.ts`
- Modify: `apps/api/src/chat-agent.ts`, `apps/api/src/post-turn.ts`
- Modify: `apps/api/src/access.ts` is intentionally unchanged (no `env`; the Access gate is off in production and stays console-only).
- Test: `apps/api/src/chat-agent.test.ts`, `apps/api/src/title.test.ts`, `apps/api/src/admin-api.test.ts`, `apps/api/src/account.test.ts`, `apps/api/src/log.test.ts`

**Interfaces:**
- Consumes Task 1 `logTo`, `recordLog`.
- Produces: every event that reaches the console also appears in `server_logs` except `access.denied`.

- [ ] **Step 1: Replace console-only calls with `logTo`/`recordLog`**

- `index.ts`: `app.onError` becomes `async (error, c) =>` and `await logTo(c.env, "error", "request.failed", {...})`; both delete-failure catches `await logTo(c.env, ...)`; `runDaily` uses `await logTo(env, "info", event, await job())` and `await logTo(env, "error", "job.failed", {...})`; the `scheduled` handler's two `log` calls become `await logTo(env, ...)`.
- `admin-api.ts`: `adminApp.onError` becomes async and awaits `logTo(c.env, "error", "admin.request.failed", {...})`; `tryPassword` awaits `logTo(c.env, "warn", "admin.login.refused", { requestId: c.var.requestId })`.
- `account.ts`: in the stream `pull`, `await logTo(env, "error", "account.export.failed", {...})`.
- `finish-each.ts`: `onError` type becomes `(id: string, error: unknown) => void | Promise<void>` and the call becomes `await onError(id, error)`.
- `conversations.ts`: `logDeleteFailed(env: Pick<Env, "DB">)` returns `(conversationId, error) => logTo(env, "error", "conversation.delete.failed", {...})`; pass `logDeleteFailed(env)` in both callers.
- `projects.ts`: same pattern for `project.delete.failed`.
- `alerts.ts`: env type becomes `Pick<Env, "ALERT_WEBHOOK_URL"> & Partial<Pick<Env, "DB">>`; keep the console `log.error` lines as they are; when `DB` is set also `await recordLog({ DB }, "error", "alert", { text })` and for each `alert.failed` `await recordLog({ DB }, "error", "alert.failed", fields)`.
- `chat-agent.ts`: replace each `this.logger.<level>(event, fields)` with `await logTo(this.env, "<level>", event, fields, this.logger)`; make the `onConnect` wrapper `async` so it can await (return `handleConnect(...)`).
- `post-turn.ts`: replace each `logger.<level>(event, fields)` in `nameConversation` and `saveMemories` with `await logTo(env, "<level>", event, fields, logger)`.

- [ ] **Step 2: Add capture tests**

- `chat-agent.test.ts` first test (after the `logger.info` waitFor): waitFor a `server_logs` row with `event = 'chat.turn.ended'` whose parsed `fields.conversationId === id`; assert `level` is `info`, parsed fields match `{ conversationId: id, modelId: "mock:@cf/openai/gpt-oss-120b", inputTokens: 10, outputTokens: 20, status: "completed" }` and `latencyMs` is a number, and the raw `fields` text does not contain `"Hello"`.
- `title.test.ts` in "never replaces a name that the user gave": waitFor a `chat.title.ended` row whose parsed fields match `{ conversationId: id, requestId: "r1", latencyMs: expect.any(Number) }` and have a string `modelId`.
- `admin-api.test.ts` in "signing in to AdminApi": new test `"writes a refused login to the server logs, without the password"`: call `login("wrong-password", { ip: "192.0.2.9" })`; expect 401; read `requestId = response.headers.get("X-Request-Id")`; query `SELECT level, event, request_id, fields FROM server_logs WHERE event = 'admin.login.refused'`; expect exactly `[{ level: "warn", event: "admin.login.refused", request_id: requestId, fields: "{}" }]` and the JSON of the result not to contain `"wrong-password"`.
- `account.test.ts` "the daily job removes sessions that have ended": after `worker.scheduled(...)`, query `SELECT DISTINCT event FROM server_logs` and expect the event names to include `logs.cleaned` and `usage.cleaned` (Task 3 adds `logs.cleaned`; add that assertion in Task 3 if run before it).
- `log.test.ts`: new test `"records an alert without a webhook"`: `expect(await sendAlert({ DB: env.DB }, "Problem")).toBe(false)`; query the `alert` row and expect `level` `error`, `event` `alert`, `fields` `{"text":"Problem"}`.

- [ ] **Step 3: Run the affected API tests**

Run:
`pnpm --filter api exec vitest run src/log.test.ts src/chat-agent.test.ts src/title.test.ts src/memory.test.ts src/account.test.ts src/admin-api.test.ts src/admin-users.test.ts`
Expected: PASS. `memory.test.ts` "keeps the text out of D1 and the logs" must also pass, proving no message text reaches `server_logs`.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src
git commit -m "Write existing server log events to D1

Refs #87

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: List and clean server logs in AdminApi

**Files:**
- Modify: `packages/shared/src/admin.ts` (add `LOG_RANGES`, `LogRange`, `LogsQuerySchema`, `ServerLogEntrySchema`, `LogsPageSchema`, `LogsQuery`, `ServerLogEntry`, `LogsPage`)
- Create: `apps/api/src/admin-logs.ts`
- Modify: `apps/api/src/admin-api.ts` (route `GET /api/admin/logs`)
- Modify: `apps/api/src/index.ts` (daily job `logs.cleaned`)
- Create: `apps/api/src/admin-logs.test.ts`
- Modify: `apps/api/src/admin-api.test.ts`, `apps/api/src/admin-roles.test.ts`
- Test: `packages/shared/src/admin.test.ts`

**Interfaces:**
- Consumes Task 1 table and `LOG_LEVELS`.
- Produces shared:
  - `LOG_RANGES = ["1h", "24h", "7d", "30d"] as const; type LogRange`
  - `LogsQuerySchema`: `{ range: z.enum(LOG_RANGES).default("24h"), level: z.enum(LOG_LEVELS).optional(), event: z.string().trim().max(100).default(""), request: z.string().trim().max(100).default(""), before: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }`; `type LogsQuery = z.infer<typeof LogsQuerySchema>`
  - `ServerLogEntrySchema`: `{ id: number, at: number, level: LogLevel, event: string, requestId: string | null, fields: z.record(z.string(), z.unknown()) }`; `LogsPageSchema`: `{ entries: array, nextBefore: number | null }`; `type LogsPage`.
- Produces `admin-logs.ts`: `listLogs(db: Db, query: LogsQuery, now?: number): Promise<LogsPage>` and `cleanLogs(env: Pick<Env, "DB">, now?: number): Promise<{ count: number }>`; `LOG_RETENTION_MS = 30 * DAY_MS`.

- [ ] **Step 1: Write the failing tests**

`packages/shared/src/admin.test.ts`: test `LogsQuerySchema` defaults (`{}` parses to `{ range: "24h", event: "", request: "", limit: 50 }`), filters (`range: "30d", level: "error", event: "chat.turn.failed", request: "r1"`), and refusals (`{ range: "2d" }`, `{ level: "debug" }`, `{ limit: "101" }`).

`apps/api/src/admin-logs.test.ts`: seed rows with raw `INSERT INTO server_logs (at, level, event, request_id, fields) VALUES (?, ?, ?, ?, ?)` (remember `resetModels` in `beforeEach`). Tests:
- `listLogs` returns newest first with parsed `fields`, `at` as ms, and `nextBefore` when `limit` is smaller than the rows; following `before` returns the next page (with fixed `now`).
- Filters: `range` `1h`/`24h`/`7d`/`30d` (rows at now-30min, now-2h, now-3d, now-20d, now-31d), `level`, `event` and `request` each select only matching rows; a row older than 30 days never appears.
- `cleanLogs(env, now)` deletes rows with `at < now - 30 * DAY_MS`, keeps newer ones, returns `{ count }`.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter api exec vitest run src/admin-logs.test.ts`
Expected: FAIL — module `./admin-logs` does not exist.

- [ ] **Step 3: Implement the shared schemas, `admin-logs.ts`, route and cron job**

- Shared: add the schemas above after the audit schemas.
- `admin-logs.ts`: `RANGE_MS` maps the four ranges to ms; `listLogs` uses the `serverLogs` schema with `and(gte(at, new Date(now - RANGE_MS[query.range])), query.level ? eq(level, query.level) : undefined, query.event ? eq(event, query.event) : undefined, query.request ? eq(requestId, query.request) : undefined, query.before ? lt(id, query.before) : undefined)`, `orderBy(desc(id))`, `limit(query.limit + 1)`; parse `fields` with `JSON.parse` in a try/catch falling back to `{}`. `cleanLogs` deletes `at < now - LOG_RETENTION_MS` with a prepared statement and returns `{ count: result.meta.changes }`.
- `admin-api.ts`: `adminApp.get("/api/admin/logs", needs("audit.view"), withQuery(LogsQuerySchema, async (c, query) => c.json(await listLogs(c.var.db, query))))`; import `listLogs`.
- `index.ts`: import `cleanLogs`; add `"logs.cleaned": () => cleanLogs(env),` to `runDaily`'s jobs.

- [ ] **Step 4: Wire the route into the route and role lists, and add API tests**

- `admin-api.test.ts`: add `["GET", "/logs"]` to `ROUTES`; add a test that seeds two rows, calls `callAdmin("/logs?level=warn&event=admin.login.refused&request=r1")`, expects the matching entry with `fields` parsed and `requestId`, and that `callAdmin("/logs?range=2d")` answers 400.
- `admin-roles.test.ts`: add `"GET /logs": MANAGERS` to `ACCESS`; in "apply at once when they change", expect `(await sam.call("/logs")).status` to be 403 before the role change and 200 after it becomes admin.
- `account.test.ts`: add the `logs.cleaned` and `usage.cleaned` assertions from Task 2 Step 2.

- [ ] **Step 5: Run the tests**

Run:
`pnpm --filter api exec vitest run src/admin-logs.test.ts src/admin-api.test.ts src/admin-roles.test.ts src/account.test.ts && pnpm --filter @chatbot-ai/shared exec vitest run src/admin.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src apps/api/src
git commit -m "List and clean server logs in AdminApi

Refs #87

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: Logs page with Changes and Server logs tabs

**Files:**
- Modify: `apps/admin/app/lib/api.ts` (add `fetchLogs`)
- Rewrite: `apps/admin/app/pages/LogsPage.vue`
- Modify: `tests/e2e/admin.spec.ts`, `tests/e2e/experience.spec.ts`, `tests/e2e/screenshots.spec.ts`
- Create: `tests/e2e/screenshots/admin-logs-*.png`, `admin-logs-server-*.png` (via script)

**Interfaces:**
- Consumes Task 3 schemas and `GET /api/admin/logs`.
- Produces `fetchLogs(filters: { range: LogRange; level: LogLevel | ""; event: string; request: string }, before: number | null): Promise<LogsPage>` in `apps/admin/app/lib/api.ts`.

- [ ] **Step 1: Add `fetchLogs` and rewrite the Logs page**

`api.ts`:

```ts
export const fetchLogs = async (
  filters: { range: LogRange; level: LogLevel | ""; event: string; request: string },
  before: number | null,
): Promise<LogsPage> => {
  const query = new URLSearchParams({ range: filters.range });
  if (filters.level) query.set("level", filters.level);
  if (filters.event.trim()) query.set("event", filters.event.trim());
  if (filters.request.trim()) query.set("request", filters.request.trim());
  if (before !== null) query.set("before", String(before));
  return LogsPageSchema.parse(await call(`/logs?${query}`));
};
```

`LogsPage.vue` keeps `PageHeader title="Logs"` (description: "Changes on this site and the server's logs, newest first.") and `Tabs` from `@chatbot-ai/ui/components` with `tabs = [{ value: "changes", label: "Changes" }, { value: "server", label: "Server logs" }]`, `label="Logs"`, `id-prefix="logs"`. Panels have `role="tabpanel"`, `:id="'logs-changes'"` / `'logs-server'` and `:aria-labelledby="'logs-tab-changes'"` / `'logs-tab-server'`, shown with `v-show`. The tab starts as `"server"` when `route.query.tab === "server"`, defaults to `"changes"`; changing the tab calls `router.replace({ query: next === "server" ? { tab: "server" } : {} })` and loads that panel's first page.

- Changes panel: today's audit list and `ACTIONS`/`show` stay; `loadAudit(after: number | null = null)` uses a `latest` counter, resets the list when `after === null`, appends otherwise, sets `nextBefore`, exposes loading/error/empty ("No changes yet"), `ErrorNotice` retry and "Show more".
- Server logs panel: filters in a `<form role="search" @submit.prevent="loadLogs()">` with four `Field` labels: Time range (`Select`: Last hour `1h`, Last 24 hours `24h` default, Last 7 days `7d`, Last 30 days `30d`), Level (`Select`: All levels `""`, Error `error`, Warning `warn`, Info `info`), Event (`Input`), Request ID (`Input`), and a `Button type="submit" variant="secondary"` "Filter". Watching `range` and `level` reloads from the top.
- `loadLogs(after: number | null = null)` uses its own `latest` counter (discard stale responses), calls `fetchLogs({ range, level, event, request }, after)`, resets the list when `after === null`, appends otherwise and sets `nextLogBefore`.
- Each log row: time and request ID, the event name in `font-medium`, the level as text "Error" / "Warning" / "Info" (`text-danger` only for Error; text stays readable for the others — never colour alone), a short summary line with the present values of `modelId`, `inputTokens`/`outputTokens`, `latencyMs`, `status`, `path`, `job`, `error` and `text`, and a `<details><summary>Details</summary>` with a `<dl>` of `Request ID` and every field (`whitespace-pre-wrap text-ink wrap-anywhere`).
- Empty state: "No server logs in this time range"; loading: `role="status"` "Loading..." ; error: `ErrorNotice` with retry; "Show more" when `nextLogBefore !== null`.
- Long values wrap at 390px (`wrap-anywhere`); no horizontal scroll.

- [ ] **Step 2: Add e2e tests**

`tests/e2e/admin.spec.ts` (serial suite): test `"server logs filter by level, event and request"`:
1. `signInAsAdmin(page)`, wait for the Overview heading.
2. Trigger a refused login with `page.request.post(`${adminUrl}/api/admin/session`, { headers: { Origin: adminUrl }, data: { username: "nobody", password: "wrong-password" } })`; expect 401 and read `x-request-id`.
3. `openPage(page, "Logs")`; click tab "Server logs"; select Level "Warning"; fill Event `admin.login.refused`; click "Filter"; expect a list item containing `admin.login.refused` and `Warning`.
4. Fill Request ID with the captured id; click "Filter"; expect exactly one list item with `admin.login.refused`.
5. Fill Request ID `no-such-request`; click "Filter"; expect "No server logs in this time range".

`tests/e2e/experience.spec.ts` admin pages: after the Logs page scan, click the "Server logs" tab, wait for `Loading...` to disappear, and `scan(page)`.

`tests/e2e/screenshots.spec.ts`: add `ADMIN_DATA.audit` (one audit entry, `nextBefore: null`) and `ADMIN_DATA.logs` (three entries: info `chat.turn.ended` with model/tokens/latency, warn `admin.login.refused`, error `chat.turn.failed` with error; `nextBefore: 1`). Add `["logs", "Saved connection"]` to the admin screens loop and, after the loop, open `${adminUrl}/logs?tab=server`, wait for `chat.turn.failed`, and `shoot(page, "admin-logs-server")`.

- [ ] **Step 3: Apply the migration to the dev container and rerun e2e**

Run:
`docker compose exec dev pnpm --filter api run db:migrate:local && docker compose restart dev`

Then:
`pnpm exec playwright test tests/e2e/admin.spec.ts tests/e2e/roles.spec.ts tests/e2e/experience.spec.ts`
Expected: PASS.

- [ ] **Step 4: Update screenshots and look at them**

Run: `./scripts/update-screenshots.sh --update-snapshots=all`, then keep only the new `tests/e2e/screenshots/admin-logs-*.png` files and restore any other modified screenshot with `git checkout -- <path>`. Open the four light/dark and desktop/phone pictures of both tabs and check: Logs tab bar, filter controls, long values wrapped, status readable without colour. Then rerun `./scripts/update-screenshots.sh` with no flag and expect it to pass.

- [ ] **Step 5: Run all checks**

Run: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && sh scripts/check-migrations.sh`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add apps/admin/app tests/e2e
git commit -m "Show server logs on the Logs page

Refs #87

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: Wrap up

- [ ] Update `PROGRESS.md` (built list, next issue, any open checks), `docs/decisions.md` (corrections only), and save lessons if any are confirmed.
- [ ] Commit the notes, push `claude/87-server-logs`, open the pull request titled `Show server logs on the admin Logs page (#87)` with `Closes #87`.
