# Runbook

What to do when something goes wrong on the deployed site. Run the commands in `apps/api`, signed in with
`pnpm exec wrangler login`. The API Worker is `chat-staging`, the admin Worker is `admin-production`, and both
belong to the `production` environment.

## Find out what happened

Open the Worker in the Cloudflare dashboard, then Observability. Every line is one JSON object with an `event`.

| To find | Filter by |
| --- | --- |
| Failed answers | `event = chat.turn.failed`, then read `error` |
| One request | `requestId`, which the browser has as the response header `X-Request-Id` |
| All answers of one browser tab | `connectionRequestId`, the `requestId` of the request that opened its socket |
| Alerts, also those the webhook missed | `event = alert` |
| Usage that could not be written | `event = usage.write.failed` |

To follow it live: `pnpm exec wrangler tail --env production`. The logs never hold message text.

## Turn off a model

Admin site, Models, Disable. For the default model, set another default first. Answers that are running finish,
and the next message uses the new choice.

If the admin site does not work (use the IDs from the `models` table):

```bash
pnpm exec wrangler d1 execute DB --remote --env production --command \
  "UPDATE settings SET value = 'NEW_ID' WHERE key = 'default_model_id'
     AND EXISTS (SELECT 1 FROM models WHERE id = 'NEW_ID' AND enabled = 1)"
```

## Stop all model costs

Admin site, Settings, set "Cost of the whole site a day" to 0. Every new message is then refused with a clear text,
and old chats can still be read.

## Close sign-ups

The chat site is behind Cloudflare Access: in Zero Trust, Access, Applications, edit the policy of the chat site so
that it allows only known addresses.

## Roll back a Worker

```bash
pnpm exec wrangler versions list --env production
pnpm exec wrangler rollback VERSION_ID --env production --message "why"
```

For the admin site, run the same in `apps/admin`. A rollback changes only code, not D1, R2 or secrets. Migrations work
with the code before them (rule 8), so one version back is safe; for older ones, read the migrations in between first.
A rollback cannot cross a Durable Object migration (`migrations` in `wrangler.jsonc`).

## Restore the database

Time Travel can go back 7 days on the Workers Free plan and 30 days on the Paid plan.

1. Set the site's daily cost to 0, so nothing new is written.
2. Look at the time you want, then restore. Wrangler shows the bookmark of the state before the restore: keep it, because
   it is the way back.

   ```bash
   pnpm exec wrangler d1 time-travel info DB --env production --timestamp 2026-01-31T10:00:00Z
   pnpm exec wrangler d1 time-travel restore DB --env production --timestamp 2026-01-31T10:00:00Z
   ```

3. Check the sign-in, the chat list and the admin site, then set the cost limit again.

Only D1 goes back. Messages are in Durable Objects and files are in R2, so after a restore:

- A chat created after that time is missing from the list. Its messages still exist but nothing points to them.
- A chat deleted after that time is in the list again, but empty.
- Users banned after that time are not banned any more, and settings and limits are the old ones. Check the audit page
  before the restore and repeat those changes.

## Change a secret

`pnpm exec wrangler secret put NAME --env production` asks for the value without showing it, and applies it at once.

| Secret | What else to do, and what happens |
| --- | --- |
| `BETTER_AUTH_SECRET` | Signs out every user and the admin. Stored OAuth tokens become unreadable; users sign in again. |
| `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_SECRET` | Create the new one at the provider, set it here, test a sign-in, then delete the old one. |
| `ADMIN_PASSWORD` | At least 16 characters. Signs the admin out everywhere. |
| `ALERT_WEBHOOK_URL` | Then use "Send a test alert" in Settings. |

## Alerts

| Alert | What to do |
| --- | --- |
| A model was removed by its provider | Nothing, if the default moved. Check the new default, and add a new fallback to it. |
| ... and has no enabled fallback | Chats fail now. Test and enable another model, and set it as the default. |
| A model failed 3 daily checks | Press Test on the admin site. If it fails again, disable the model. |
| The site reached its daily cost limit | Look at Usage for one user with most of the cost. Ban them, lower their limit, or raise the site's. |
| A daily job failed | Search the logs for `event = job.failed`. The job runs again the next day. |

## Privacy at the AI Gateway

AI Gateway stores prompts and answers by default. The app sends `collectLog: false` and `skipCache: true` with every
model call (`PRIVATE_CALL` in `apps/api/src/models.ts`), so it stores neither. To be sure also for other callers, turn
off Logs in the gateway's settings (AI, AI Gateway, `chatbot-ai`, Settings).
