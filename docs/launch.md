# Launch checklist

How to open the chat site to everyone. Until then it stays behind Cloudflare Access. Only the owner does the steps
marked **owner**. Tick a box only after you saw it work. Commands run in `apps/api`.

## 1. Before the launch

### Production secrets (owner)

`pnpm exec wrangler secret list --env production` shows the names, never the values.

- [ ] `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
- [ ] The Google and GitHub client secrets are new. The first ones were pasted into a chat.
- [ ] `ADMIN_PASSWORD` is long, random and used nowhere else. The server refuses fewer than 16 characters.
- [ ] `ALERT_WEBHOOK_URL` is set, and "Send a test alert" in Settings arrives.
- [ ] `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`: in the Cloudflare dashboard, Turnstile, add a widget for the
      hostname `chat-staging.mailuan-aus.workers.dev` in "Managed" mode. Without them sign-ups cannot be opened.

### Sign-in at Google and GitHub (owner)

- [ ] Redirect URLs are exactly `https://chat-staging.mailuan-aus.workers.dev/api/auth/callback/google` and
      `.../api/auth/callback/github`. `http://localhost` belongs in a separate app for development.
- [ ] Google's consent screen is "In production", not "Testing", which lets in only listed test users. It asks for the
      addresses of the `/privacy` and `/terms` pages.

### Money and limits (owner)

- [ ] Settings on the admin site: messages and tokens for each user, and the cost of the whole site a day.
- [ ] A budget alert in the Cloudflare dashboard (Billing), and a spend limit in the AI Gateway if the plan has it.
- [ ] The plan fits. The Workers Free plan has daily limits for requests and D1 writes for the whole account, and when
      they are used up the site stops until 00:00 UTC. It also refuses some models.
- [ ] Logs are off in the AI Gateway settings, because the privacy page says that prompts are not logged.

### Legal text (owner)

- [ ] `apps/chat/src/lib/operator.ts` has the name and a contact. The pages say so while it is empty.
- [ ] Someone who knows the law of your country has read `/terms` and `/privacy`. They are drafts that describe what the
      app does, not legal advice.

### Checks that are still open

- [ ] Two real accounts on the deployed site cannot see each other's chats and files (M2).
- [ ] An open chat uses a new default model after a switch (M3).
- [ ] A real image and a real PDF get an answer, and the bucket is empty after the chat is deleted (M5).
- [ ] Restore drill, with the time it took written in `docs/runbook.md`.
- [ ] The real model's rate limit is known: `pnpm --filter api run probe-rate-limit`. Ask the owner before each run.
- [ ] Turnstile shows and passes on the deployed sign-in page, still behind Access.

## 2. Launch (owner approves, in this order)

1. Sign-ups are closed in the admin site's Settings.
2. Set `"IS_PUBLIC": "true"` in `apps/api/wrangler.jsonc`, merge it and deploy. Access still guards the site, so nothing
   is open yet.
3. In Zero Trust, Access, Applications, delete the application for `chat-staging.mailuan-aus.workers.dev`. **From here the
   site is public.** Leave any other application alone.
4. Check in a private window: the sign-in page loads, `/api/conversations` answers 401, and
   `https://admin-production.mailuan-aus.workers.dev` still asks for its login and its API answers 401.
5. Sign in with an account that exists. Send a message, reload, and stop an answer.
6. Open sign-ups in Settings. Create a new account, export its data, and delete it.
7. Look at Usage and the logs after an hour, and again after a day.

## 3. Go back

| Problem | Do this |
| --- | --- |
| Too many or bad new accounts | Close sign-ups in Settings |
| Costs rise | Set the site's daily cost to 0 in Settings |
| The new version is broken | `pnpm exec wrangler rollback`, see the runbook. If you go back to a version before M7, first add the Access application again: that version answers only through Access. |
| Everything must close | "Close the whole site" in the runbook |

## Known limits, accepted for now

- Someone who deletes their account and joins again gets a new daily allowance. Turnstile slows this down, and the
  site's daily cost limit caps it.
- `workers.dev` hostnames have no custom firewall or rate limiting rules. With a domain of your own you can add them.
