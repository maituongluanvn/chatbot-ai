# Server logs on the Logs page (#87)

## Intent
The server already writes one JSON line per event (`log()` in `apps/api/src/log.ts`) to Workers
Logs. Today only the Cloudflare dashboard or `wrangler tail` can read them. Owners and admins
should read the same events on the admin site's Logs page (the Audit page after #88), with no
Cloudflare account and no extra token.

## Goals
- Keep each server log event in D1 (`server_logs`) and show it on the Logs page.
- Who may see them: `audit.view` (owner + admin), the same people who see the change history.
- Keep 30 days; the daily cron deletes older rows.
- Filters: time range (last hour, last 24 hours, last 7 days, last 30 days), level (info, warn,
  error), event name and request ID. Newest first, with "Show more".
- Stored fields hold IDs, model, tokens, latency, status and error names only — never chat
  message text or secrets (rule 9). A fixed allowlist is applied when writing.
- The admin route exists only in AdminApi (rule 13). The migration only adds a table (rule 8).

## Non-goals
- Cloudflare invocation logs, uncaught exceptions and Workers Traces.
- Logs in the chat app, live streaming, or alerts built from log lines.
- Changing what is written to the console today.

## Constraints and decisions
- **Own store in D1, not the Workers Observability API** (owner's choice). No new Cloudflare
  token; works with `docker compose up` and an empty `.env` (rule 12); testable end to end;
  retention and filters are ours; the allowlist enforces rule 9. The trade-off: only events
  logged after the deploy appear, and the history starts empty.
- Workers Free plan: D1 allows 100,000 rows written a day and 5 GB in total. A turn logs a few
  events, and errors and jobs log only when they happen — not one row per HTTP request.
- A failed log write never fails the request or job that logged it.
- The admin app stays in English, like its other pages.
- #88 (rename Audit to Logs at `/logs`, with `/audit` redirecting) is done first, in its own
  branch and pull request; #87 stacks on it.

## Approaches
1. **Own store in D1 (chosen).** A new table filled by the same calls that log to the console,
   read by AdminApi. Full control of fields, retention and filters; no external dependency.
2. Workers Observability API. Nothing to store, includes invocation logs, but needs a Cloudflare
   API token secret and account ID, keeps only 7 days on the Free plan, depends on an external
   API, and cannot show real rows locally or in end-to-end tests.
3. Reading the existing `usage_events` only. Already holds model, tokens and latency, but has
   no warnings, errors, job failures or alerts — not server logs.

## Parts
- **Data:** `server_logs` (`id`, `at`, `level`, `event`, `request_id`, `fields` as JSON) with
  indexes for time, request ID, level and event; Drizzle schema; migration
  `0014_server_logs.sql`. The daily cron gets a `logs.cleaned` job that deletes rows older than
  30 days. Deleting an account also deletes the rows that name its chats or projects.
- **Capture:** `log.ts` gains a writer that takes the Worker env: it logs to the console exactly
  as today and inserts the row, awaiting the insert and swallowing any failure. The call sites
  that have the env use it (requests, the AdminApi, the ChatAgent with its env, jobs and alerts).
  Only allowlisted field names reach the database; unknown fields are dropped for storage.
  `requestId` is copied into `request_id` for filtering.
- **API:** `GET /api/admin/logs` in AdminApi under `audit.view`, with Zod schemas in
  `packages/shared/src/admin.ts`. Query: `range` (`1h`, `24h`, `7d`, `30d`; default `24h`),
  `level`, `event`, `request` (request ID), `before` (last ID shown) and `limit` (1–100, default
  50). Answer: `{ entries, nextBefore }`, newest first. A time range never reaches past 30 days.
- **Screen:** the Logs page has two tabs, "Changes" (today's audit list, unchanged) and
  "Server logs", with the tab in `?tab=server`. The Server logs tab has the four filters, rows
  with time, level (text, never colour alone), event, a short summary and expandable details,
  plus empty, loading and error states and "Show more". Changing a filter reloads from the top
  and discards answers to older filters. Long values wrap at 390px.
- **Tests:** API tests for every filter, pagination, the 30-day cutoff, each role (owner and
  admin allowed, support and viewer refused) and the allowed case; capture tests that every
  event kind writes a row, unknown fields including message text are dropped, and a failed write
  does not throw; an e2e test that triggers a real `admin.login.refused` and finds it by level,
  event and request ID; axe scan and screenshots of the Logs page at both widths and themes.

## Left to the builder
Module and function names, exact row layout and badge styles, whether the event filter is a
select or a text field, and how the alert sentence (`text`) is shown.
