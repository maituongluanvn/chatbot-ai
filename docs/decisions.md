# Decisions

Settled choices and their reasons. Not loaded into every session: read the part you touch before you change a
design. The few that are easiest to undo by mistake are in PROGRESS.md. Newest first. Add a new one here, not there,
unless forgetting it would break something in many kinds of task.

## Product and operations

- 2026-12-28: Premium issues (#39, #40, #42, #44) wait for an enterprise offering: #46 lists them, #45 is plan gating.
- 2026-12-28: The owner chose a new look for both apps, adapted from the DeepSeek design analysis. See `DESIGN.md`.
- 2026-12-27: The default model is `@cf/openai/gpt-oss-120b` with Gemma as its fallback, because the Workers Free plan
  refuses DeepSeek V4.1 Flash. Other models start disabled until a test passes.
- 2026-12-28: The chat site is public at `chatbot.mailuan.app` (#63), a custom domain of the `chat-staging` Worker.
  `workers.dev` is off, so there is one origin. The Worker keeps its name for the admin's service binding.
- 2026-12-27 (replaced by #63): The address is `chat-staging.mailuan-aus.workers.dev`, because the owner does not want to buy a domain
  now. A self-hosted Access application protects it; the Worker's own "Access" tab blocks WebSockets.
- 2026-12-27: The owner put off the live checks on the deployed site. Do the two-account check before anyone else
  uses the site.
- 2026-12-27: Only models on Workers AI. Others (such as `openai/...`) need the owner to change CLAUDE.md first.
- 2026-12-26: Project memory stays in plain files here, not in a memory server, which adds upkeep and no gain.

## Admin site

- 2026-12-27: Four admin roles. `PERMISSIONS` in `packages/shared/src/admin.ts` is the only list of who may do what;
  AdminApi checks it, the admin app only hides what would be refused. The built-in `admin` is always an owner and has
  no D1 row. Only an owner changes an owner. Nobody changes their own role or removes themselves.
- 2026-12-27: The server makes every team password and shows it once, because D1 holds only a fast hash (the Free plan
  has no CPU time for a slow one). People never choose one.
- 2026-12-28: The admin site takes the AI Gateway token (#26), encrypted with AES-GCM. The token goes in and never comes
  out: only its last 4 characters. Changing or removing the connection asks for the admin password again and alerts.
- 2026-12-28: Account ID 32 zeros reaches the mock on a local Worker only, so browser tests can connect without a model.
- 2026-12-27: The admin site has a login page instead of Access: `admin` / `adminadmin` locally, only a strong
  password when deployed. The chat site keeps Access.
- 2026-12-26: The admin site is a separate app on its own hostname, so its API needs no public address.

## Chat, files and accounts

- 2026-12-29: A chat asks its knowledge base with the newest question, up to 6 passages inside the document budget,
  numbered in `<source>` tags. The numbers come from the server's own retrieval, never from the answer text, so a
  made-up [n] is never a source. `MessageMetadata` holds the sources and the base's ID, and a passage loads through
  the owner-checked route under its knowledge base.
- 2026-12-29: A knowledge document is indexed after the upload answers (`waitUntil`), and the 15-minute job picks up
  any document left waiting or indexing. A failure keeps a sentence for the user, never any text. Embeddings go
  through the gateway of `getModel()` and record usage as kind `embedding`; `usage_daily` counts their tokens, not
  messages.
- 2026-12-29: The knowledge index is Vectorize `chatbot-knowledge`, 1024 dimensions, cosine, one namespace per user,
  with passages in R2 under `knowledge/passages/`. Locally, without the binding, the mock index scores the words of
  those passages, so an empty `.env` still searches.
- 2026-12-28: The usage page reads `usage_daily` only, for the session's own user and never a user ID from the
  request. Days and months are UTC, and a day or month with no row shows zero rather than being left out.
- 2026-12-28: Visitors chat as guests (#57), with Better Auth's anonymous plugin, so every owner check stays. A guest
  may send 20 messages in total (`guestMessages` on the admin site, 0 turns guests off) and only chat: uploads,
  agents, projects, export and deleting the account answer 403. Signing in moves the guest's chats into the account.
- 2026-12-28: A visitor chooses "Continue as guest" on the sign-in page (#59); the app never starts a guest unasked.
- 2026-12-28: Until the owner wants accounts, the Worker variable `SHOWS_SIGN_IN` hides the chat app's sign-in (#61):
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
- 2026-12-26: The chat app signs in with Google and GitHub only, with no passwords.
