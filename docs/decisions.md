# Decisions

Settled choices and their reasons. Not loaded into every session: read the part you touch before you change a
design. The few that are easiest to undo by mistake are in PROGRESS.md. Newest first. Add a new one here, not there,
unless forgetting it would break something in many kinds of task.

## Product and operations

- 2027-01-01: Both apps use Nuxt UI 4's default design system (#103): primary green, neutral slate,
  default `--ui-radius` (0.25rem), Nuxt UI shadows, Lucide icons bundled at build time and Be
  Vietnam Pro 400/500/600/700. Shared components stay in `packages/ui`, rebuilt on Nuxt UI with
  explicit imports (`autoImport: false`, `components: false`). The CSP stays `style-src 'self'`:
  `nuxtUiCspPlugin()` in `packages/ui/nuxt-ui.mjs` replaces Nuxt UI's runtime colors plugin, which
  injects an inline `<style>`, with a static palette in `packages/ui/src/styles.css`, and patches
  `useDark()` to `useDark({ disableTransition: false })` because its default also injects one.
  Accessibility overrides stay in `styles.css`: control borders (`--ui-border-accented`), dimmed
  text/placeholders (`--ui-text-dimmed`) and focus colours (primary-600 light, primary-400 dark,
  unlayered so they beat Nuxt UI's utility order). Solid primary buttons share
  `PRIMARY_BUTTON_CLASS` with important hover/active shades because Nuxt UI's `hover:bg-primary/75`
  sorts after plain overrides. The built chat and admin apps are tested under their real `_headers`
  in `launch.spec.ts` (the admin Worker is mapped on port 8788). See `DESIGN.md`.
- 2026-12-31: Usage bars count settled messages in `usage_daily` (#72): an account sees today against the daily
  limit, a guest sees every day against the guest limit. The model menu opens the usage dialog, and `/account`
  shows the same bars; tokens and cost stay on `/account`.
- 2027-01-01: A model's own daily message limit (#72 step 2) is checked in the same reservation `INSERT` as the
  user's and the site's limits, from `models.daily_messages` (NULL means none), and counted on the model that
  answered, so a fallback's answer counts against the fallback.
- 2026-12-31: The theme is System (default), Light or Dark (#70), kept in the browser with the language. `styles.css`
  holds each light/dark pair once in `light-dark()`, switched by `color-scheme` from `data-theme` on `<html>` and
  from `prefers-color-scheme` when it is absent (replaced by #103). `apps/chat/public/theme.js` sets the attribute before the first
  paint, because the CSP blocks inline scripts. The admin app has no choice and follows the device.
- 2026-12-28: Premium issues (#39, #40, #42, #44) wait for an enterprise offering: #46 lists them, #45 is plan gating.
- 2026-12-28 (replaced by #103): The owner chose a new look for both apps, adapted from the DeepSeek design analysis. See `DESIGN.md`.
- 2026-12-27: The default model is `@cf/openai/gpt-oss-120b` with Gemma as its fallback, because the Workers Free plan
  refuses DeepSeek V4.1 Flash. Other models start disabled until a test passes.
- 2026-12-28: The chat site is public at `chatbot.mailuan.app` (#63), a custom domain of the `chat-staging` Worker.
  `workers.dev` is off, so there is one origin. The Worker keeps its name for the admin's service binding.
- 2026-12-27 (replaced by #63): The address is `chat-staging.mailuan-aus.workers.dev`, because the owner does not want to buy a domain
  now. A self-hosted Access application protects it; the Worker's own "Access" tab blocks WebSockets.
- 2026-12-27: The owner put off the live checks on the deployed site. Do the two-account check before anyone else
  uses the site.
- 2026-12-29: Models of OpenAI search the web themselves (#81, `web-search.ts`), with the tool `web_search_preview` that
  Cloudflare shows for them on `/ai/v1/responses`. The model decides when; `web_searches` (3, 0 is off) is the most for one
  answer. The fee is reserved before the answer and counted from the searches in it. Searches and sources stay in the
  message but are taken out before the next model call, because another model does not know the tool.
- 2026-12-29: Models of other companies (such as `openai/...`) are allowed too, as the owner asked (#79). They go through
  the same AI Gateway and token, and need its credits or a key stored on the gateway. The app never holds a company's key.
  With an API token, `openai/...` goes to `/ai/v1/responses` through `@ai-sdk/openai` (`openai-model.ts`), as in
  Cloudflare's own examples and with `store: false`; `createAI` cannot use that address, nor fall back to such a model,
  so `chainModels` does. Everything else stays with `createAI`. Prices come from Cloudflare's public catalog. Dynamic routes are refused, because their price is unknown.
- 2026-12-26: Project memory stays in plain files here, not in a memory server, which adds upkeep and no gain.

## Admin site

- 2027-01-01: The server logs (#87) live in D1 (`server_logs`), not in the Workers Observability API: no new
  Cloudflare token, works with an empty `.env`, 30 days retention, `audit.view` (owner+admin), and an allowlist of
  fields (`STORED_FIELDS` in `log.ts`) so message text and secrets never reach the table. A new log field is dropped
  unless it is added there. A failed log write never fails its caller. Deleting an account removes the rows that name
  its chats or projects.
- 2026-12-27: Four admin roles. `PERMISSIONS` in `packages/shared/src/admin.ts` is the only list of who may do what;
  AdminApi checks it, the admin app only hides what would be refused. The built-in `admin` is always an owner and has
  no D1 row. Only an owner changes an owner. Nobody changes their own role or removes themselves.
- 2026-12-27: The server makes every team password and shows it once, because D1 holds only a fast hash (the Free plan
  has no CPU time for a slow one). People never choose one.
- 2026-12-28: The admin site takes the AI Gateway token (#26), encrypted with AES-GCM. The token goes in and never comes
  out: only its last 4 characters. Changing or removing the connection asks for the admin password again and alerts.
- 2026-12-29: The Connection form also takes the model (#79). It is tested instead of the old default, which the new
  account may not have, and connection, model and default are saved in one batch. A new model needs the context size and
  prices of Cloudflare's list, never a guess, because the daily cost limit counts with them.
- 2026-12-28: Account ID 32 zeros reaches the mock on a local Worker only, so browser tests can connect without a model.
- 2026-12-27: The admin site has a login page instead of Access: `admin` / `adminadmin` locally, only a strong
  password when deployed. The chat site keeps Access.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs no public address.

## Chat, files and accounts

- 2026-12-28: The usage page reads `usage_daily` only, for the session's own user and never a user ID from the
  request. Days and months are UTC, and a day or month with no row shows zero rather than being left out.
- 2026-12-28: Visitors chat as guests (#57), with Better Auth's anonymous plugin, so every owner check stays. A guest
  may send 20 messages in total (`guestMessages` on the admin site, 0 turns guests off) and only chat: uploads,
  agents, projects, export and deleting the account answer 403. Signing in moves the guest's chats into the account.
- 2026-12-28: A visitor chooses "Continue as guest" on the sign-in page (#59); the app never starts a guest unasked.
- 2026-12-28: The Worker variable `SHOWS_SIGN_IN` can hide the chat app's sign-in (#61), as it did until #85:
  visitors are guests at once and nothing links to `/sign-in`. It is `"true"` locally, so the sign-in tests run.
  Only the UI hides; a typed `/sign-in` still works, and the server is unchanged.
- 2026-12-28: A guest starts without Turnstile, so that button works with one click. Instead one address (an IPv6 /64)
  starts 5 guests a day, the site's daily cost limit holds, and a daily job removes guests whose sessions ended.

- 2026-12-28: Agent templates are texts in the chat app's catalogs that only fill the new-agent form, so they come in
  the user's language and the server checks the result like any agent. Duplicate is a plain create in the browser.
- 2026-12-28: An archived project keeps its chats and refuses new ones (409). Moving a chat into another user's or an
  archived project is a 400 for the chat's owner, so it reveals nothing about the project.
- 2026-12-28: The instructions of a turn are the admin's prompt, then the project's, then the agent's.
- 2026-12-28: Project memory (#34) is written after a completed answer by the title model, as at most five facts of
  500 characters, 200 per project; the oldest goes when it is full. It is sent as context labelled as notes, within
  2,000 tokens. Off means no call and nothing sent. Its call is `kind = 'memory'` in `usage_events`, not a message.

- 2026-12-28: An agent's instructions are in D1 (`agents`): they are the user's settings, not message text, so rule 1
  does not apply. Deleting one removes its row, and its chats go on without its instructions and model. Project
  instructions (#34) are in a Durable Object only because that issue also keeps the project's memory there.
- 2026-12-28: The model of a turn is the chat's own, then its agent's, then the default. A disabled one falls back to
  the default with a notice, as a chat's own model always did. The admin's prompt comes before the agent's.
- 2026-12-28: The Agents page is at `/my-agents`, because `/agents/*` is the chat's WebSocket, in the Worker and in the
  dev proxy. The API is `/api/agents` for the same reason.

- 2026-12-27: Sign-ups are off until an admin opens them; deployed, that also needs Turnstile keys.
- 2026-12-27: A deleted account's usage moves to the user "deleted", so the site's daily cost limit still counts it.
- 2026-12-27: Deleting a chat sets `deleted_at`, then clears the Durable Object, then removes the row. A daily job
  retries unfinished deletes.
- 2026-12-27: AI Gateway keeps no log of a call (`collectLog: false`), because its log holds prompts. Usage is in D1.
- 2026-12-27: A message holds a `data-file` part with the file's ID, and the server fills in the rest from D1. The
  content is added only when the model is called. File types are detected from the content, not the name.
- 2026-12-27: A row in `files` exists before its objects in R2, and goes after them, so no object is ever untracked.
- 2026-12-27: To edit or regenerate, the browser names a saved message and the server cuts the transcript. The
  browser never sends the history, and a refused request removes nothing.
- 2026-12-27: Markdown becomes Vue elements from a parsed tree, with no HTML string and no sanitizer to keep up to date.
- 2026-12-27: Untitled chats show "New chat", not the first message: rule 1 keeps its text out of D1.
- 2026-12-31: Admins make accounts that sign in with a username and password (#85), for people without Google or
  GitHub. The server makes each password, so one SHA-256 is enough on the Free plan, and no route lets anyone sign up
  or choose one. Better Auth needs an email, so it gets `<username>@account.invalid`, which no screen shows.
- 2026-12-31: Sign-in shows on the deployed site again (`SHOWS_SIGN_IN`), so those accounts can use it (#85).
- 2026-12-26: Google and GitHub for people who sign up themselves; nobody chooses a password here.
- 2027-01-01: Tests never deploy. "Deploy production" is a manual workflow that deploys `master` right away, with no test gate (#101).
