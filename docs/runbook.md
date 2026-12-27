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

## The AI Gateway connection

The admin site saves it in the table `ai_connection`, which always has one row. While `mode` is `environment`, the site
uses `AI_GATEWAY_ID` from `wrangler.jsonc` through its own binding.

- **Change the token:** create the new one in Cloudflare, enter it on the Connection page, press "Test and save", then
  delete the old one in Cloudflare.
- **Change `BETTER_AUTH_SECRET`:** the key of the saved token is made from it. The token cannot be read from that moment
  and chats fail, because the site never uses another account in its place. Enter the token again at once, or first
  switch to "This Cloudflare account".
- **Someone else changed it:** you received an alert that you did not expect. Remove the connection, change
  `ADMIN_PASSWORD`, and delete the token in Cloudflare. The audit page shows who did it and which account received the
  messages. Then remove everyone on the Team page whom you do not know, because their sessions do not end with that secret.
- **After a database restore:** the connection of that time is back, maybe with a token that no longer exists. Open the
  Connection page and save the right one again. Then test the models, because their results are old too.
- **After a rollback to a version before M8:** that code does not know the table and uses `AI_GATEWAY_ID` with the
  binding. The saved connection is used again as soon as the newer version is back.

To remove it when the admin site does not work:

```bash
pnpm exec wrangler d1 execute DB --remote --env production --command \
  "UPDATE ai_connection SET mode = 'environment', account_id = NULL, gateway_id = NULL,
     token_encrypted = NULL, token_last4 = NULL, version = version + 1"
```

## Someone must lose access to the admin site

Admin site, Team, Remove. It ends their session at once. "New password" does the same but keeps the account. If the
admin site does not work:

```bash
pnpm exec wrangler d1 execute DB --remote --env production --command \
  "DELETE FROM admin_accounts WHERE username = 'NAME'"
```

## Stop all model costs

Admin site, Settings, set "Cost of the whole site a day" to 0. Every new message is then refused with a clear text,
and old chats can still be read.

## Close sign-ups

Admin site, Settings, Accounts: clear "New people can join" and save. It applies to the next sign-in, also one that is already at Google or GitHub.
People who have an account can still sign in. If the admin site does not work:

```bash
pnpm exec wrangler d1 execute DB --remote --env production --command \
  "DELETE FROM settings WHERE key = 'allows_sign_ups'"
```

## Close the whole site

In Zero Trust, Access, Applications, add the self-hosted application for the chat hostname again, with a policy for
known addresses. That is enough to stop everyone else. Then set `IS_PUBLIC` to `"false"` in `apps/api/wrangler.jsonc`,
set the new audience value as `CHAT_POLICY_AUD`, and deploy. The admin site keeps its own login all the time.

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
- An account deleted after that time is back, with empty chats. Delete it again, because the user asked for that.
- Admin accounts removed after that time can sign in again, and old roles and passwords are back. Check the Team page first.
- Users banned after that time are not banned any more, and settings and limits are the old ones. Check the audit page
  before the restore and repeat those changes.

**Restore drill:** not done yet, so the time it takes is not known. There is no staging database to practise on.

## Change a secret

`pnpm exec wrangler secret put NAME --env production` asks for the value without showing it, and applies it at once.

| Secret | What else to do, and what happens |
| --- | --- |
| `BETTER_AUTH_SECRET` | Signs out every user and everyone on the admin site. They sign in again with the same passwords. The AI Gateway token must be entered again. |
| `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_SECRET` | Create the new one at the provider, set it here, test a sign-in, then delete the old one. |
| `ADMIN_PASSWORD` | At least 16 characters. Signs the built-in owner `admin` out everywhere, and nobody else on the Team page. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Change both together. With a wrong pair nobody can sign in; people already signed in stay. |
| `ALERT_WEBHOOK_URL` | Then use "Send a test alert" in Settings. |

## Alerts

| Alert | What to do |
| --- | --- |
| A model was removed by its provider | Nothing, if the default moved. Check the new default, and add a new fallback to it. |
| ... and has no enabled fallback | Chats fail now. Test and enable another model, and set it as the default. |
| A model failed 3 daily checks | Press Test on the admin site. If it fails again, disable the model. |
| The site reached its daily cost limit | Look at Usage for one user with most of the cost. Ban them, lower their limit, or raise the site's. |
| Chats fail. The saved token cannot be read | `BETTER_AUTH_SECRET` changed. Enter the token again on the Connection page. |
| The connection was changed or removed | Nothing, if it was you. If not, see "The AI Gateway connection". |
| A daily job failed | Search the logs for `event = job.failed`. The job runs again the next day. |

## Privacy at the AI Gateway

AI Gateway stores prompts and answers by default. The app sends `collectLog: false` and `skipCache: true` with every
model call (`PRIVATE_CALL` in `apps/api/src/models.ts`), so it stores neither. To be sure also for other callers, turn
off Logs in the gateway's settings (AI, AI Gateway, `chatbot-ai`, Settings).

## Load test

It runs only against the local stack, with the mock model: `docker compose exec dev pnpm --filter api run load-test 50 5`
opens 50 chats at once with 5 messages each, while 20 users keep reading their chat lists. It fails when an answer is
lost or a message is not saved.

On 2026-12-27, in Docker on a Mac laptop: 250 of 250 answers arrived and were saved, in 16 s. The first word came after
1.3 s (median) and 1.5 s (p95), and a chat list took 0.3 s and 0.9 s. These numbers compare one version with another.
They do not say how fast Cloudflare is, and the mock model answers at once.
