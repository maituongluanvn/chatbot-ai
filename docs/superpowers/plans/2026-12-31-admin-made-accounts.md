# Accounts made by an admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin creates an account; its owner signs in to the chat site with username and password.

**Architecture:** Better Auth 1.7.32 `username` plugin with email and password enabled but sign-up off. AdminApi writes the `user` and `account` rows itself in one audited `batch()`. The server makes every password.

**Tech Stack:** Better Auth, D1 with Drizzle, Hono, Zod, Vue 3, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-admin-made-accounts-design.md`

## Global Constraints

- Issue #85, branch `claude/85-admin-made-accounts`; every commit ends with `Refs #85`, the PR says `Closes #85`.
- Passwords: `randomBytes(24).toString("base64url")`, hashed with `hashPassword` of `admin-accounts.ts`, shown once, never logged. Nobody can set one.
- Only `POST /api/auth/sign-in/username` is added to `AUTH_ROUTES`.
- Admin routes exist only in `AdminApi`, behind `needs("users.edit")`.
- The made-up address is `<username>@account.invalid`. No screen shows it.
- In code and screens these accounts are not called "guest".
- Migrations only add. Tests never call a real model. UI follows `DESIGN.md` and `packages/ui`.
- Check the Better Auth docs for the username plugin before Task 1.

## Review Focus

- Username typed with capitals or spaces around it: signs in to the same account (Task 1).
- Two admins create the same name: one gets 409, no half-made account is left (Task 2).
- "New password" for a Google or GitHub user: 404, their account is unchanged (Task 2).
- A banned account signs in: the "suspended" message, not "wrong password" (Task 4).
- Such a user deletes their account: they confirm with the username (Task 4).

---

### Task 1: Sign-in with username and password

**Files:**
- Modify: `apps/api/src/auth.ts`, `apps/api/src/index.ts` (`AUTH_ROUTES`), `packages/db/src/auth-schema.ts` (generated)
- Create: `packages/db/migrations/0012_usernames.sql`, `apps/api/src/password-sign-in.test.ts`

**Interfaces:**
- Produces: columns `user.username` (unique) and `user.display_username`; `POST /api/auth/sign-in/username` with `{ username, password }`.
- Consumes: `hashPassword(password: string): string` from `admin-accounts.ts`.

- [ ] **Step 1: Write the failing tests.** A helper inserts a `user` row (`username: "ann.test"`) and an `account` row (`provider_id: "credential"`, `account_id` = user ID, `password: hashPassword("p".repeat(32))`). `signInWith(username, password)` posts to the route with `Origin: ORIGIN`.

```ts
it("signs in with the right password, whatever the capitals and spaces", ...)  // 200, set-cookie, then GET /api/conversations is 200 for " Ann.Test "
it("answers the same for a wrong password and an unknown name", ...)            // equal status (401) and equal JSON body
it("opens no sign-up or password route", ...)                                   // 404: sign-up/email, sign-in/email, change-password, is-username-available, request-password-reset
it("moves a guest's chats into the account", ...)                               // guest creates a chat, signs in; the chat is listed for the account
```

- [ ] **Step 2:** Run `pnpm --filter api exec vitest run src/password-sign-in.test.ts`. Expected: FAIL (404).
- [ ] **Step 3: Implement.** In `createAuth`: `emailAndPassword: { enabled: true, disableSignUp: true, password: { hash, verify } }` with `verify({ hash, password }) => hashPassword(password) === hash`, and add `username()` to `plugins`. If spaces are not trimmed by the plugin, set its `usernameNormalization` to `value.trim().toLowerCase()`. Add the route to `AUTH_ROUTES`. Run `pnpm --filter api run auth:generate`. The migration adds both columns with `ALTER TABLE user ADD`, then `CREATE UNIQUE INDEX user_username_unique ON user (username)`.
- [ ] **Step 4:** Run the same test, then `pnpm test` and `scripts/check-migrations.sh`. Expected: all pass.
- [ ] **Step 5:** Commit "Sign in to the chat with a username and password".

### Task 2: Admin API

**Files:**
- Modify: `packages/shared/src/admin.ts`, `apps/api/src/admin-users.ts`, `apps/api/src/admin-api.ts`, `apps/api/src/admin-accounts.ts` (export `createPassword`), `apps/api/src/admin-users.test.ts`

**Interfaces:**
- Produces:
  - `CreateUserSchema = z.object({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,30}$/) }).strict()`
  - `AdminUserSchema` gains `username: z.string().nullable()`
  - `AdminUserPasswordSchema = z.object({ user: AdminUserSchema, password: z.string() })`, type `AdminUserPassword`
  - `createUser(env, actor: AdminMe, input: CreateUser): Promise<AdminUserPassword>`
  - `resetUserPassword(env, actor: AdminMe, id: string): Promise<AdminUserPassword>`
  - `POST /api/admin/users` (201) and `POST /api/admin/users/:id/password` (200)

- [ ] **Step 1: Write the failing tests** in `admin-users.test.ts`, with `signInAs(role)` from `test-admin.ts`:

```ts
it("makes an account whose password signs in, for an owner and an admin", ...)   // 201; sign-in 200; audit "user.create"; no audit row contains the password
it("refuses support and a visitor", ...)                                          // 403 and 401 on both routes, no row written
it("makes one account when the same name is added twice at once", ...)            // Promise.all: [201, 409]; one user row, one account row
it("refuses a short name and one with a space inside", ...)                       // 400
it("replaces the password and ends the sessions", ...)                            // old password 401, new 200, old cookie 401; audit "user.password"
it("has no new password for a user without a username", ...)                      // 404, account rows unchanged
```

- [ ] **Step 2:** Run `pnpm --filter api exec vitest run src/admin-users.test.ts`. Expected: FAIL (404).
- [ ] **Step 3: Implement.** `createUser`: `writeWithAudit` with `INSERT INTO user ... ON CONFLICT DO NOTHING` (`name` = username, `email_verified` 0) as the write and the `account` insert in `more` as `INSERT ... SELECT ... FROM user WHERE id = ?`; no change means `AdminRuleError("This username is taken.")`. `resetUserPassword`: update the credential row, delete sessions in `more`. Add `username` to `SELECT_USERS`, `UserRow` and `toAdminUser`.
- [ ] **Step 4:** Run the test and `pnpm typecheck`. Expected: pass.
- [ ] **Step 5:** Commit "Let admins make accounts and new passwords".

### Task 3: Admin Users page

**Files:**
- Modify: `apps/admin/app/pages/UsersPage.vue`, `apps/admin/app/lib/api.ts`, `tests/e2e/admin.spec.ts`, and any mocked user in `tests/e2e`

**Interfaces:**
- Consumes: the types and routes of Task 2.
- Produces: `createUser(values: CreateUser)` and `resetUserPassword(id: string)` in `lib/api.ts`, both `Promise<AdminUserPassword>`.

- [ ] **Step 1: Write the failing e2e test** "creates an account and shows its password once": button "Create account", field "Username", a dialog with the password and "Copy password"; after "Done" the password is nowhere on the page and the user is listed with the username.
- [ ] **Step 2:** Run `pnpm exec playwright test admin`. Expected: FAIL (no button).
- [ ] **Step 3: Implement.** Follow the password dialog of `TeamPage.vue`. Buttons only with `may("users.edit")`; "New password" only when `user.username`, behind a `ConfirmDialog` ("Their sessions end now."). Show the username instead of the email when set. If `TeamPage` and this page would hold the same dialog, move it to `app/components/PasswordDialog.vue` and use it in both.
- [ ] **Step 4:** Run the e2e test; look at 390px and 1280px, light and dark. Expected: pass.
- [ ] **Step 5:** Commit "Create accounts on the Users page".

### Task 4: Chat sign-in form and account page

**Files:**
- Modify: `apps/chat/src/lib/auth.ts`, `pages/SignInPage.vue`, `pages/AccountPage.vue`, `locales/en.ts`, `locales/vi.ts`, `apps/api/src/account.ts`, `apps/api/src/account.test.ts`, `tests/e2e/accounts.spec.ts`

**Interfaces:**
- Produces: `signInWithPassword(username: string, password: string): Promise<Text | null>`; `User` gains `username: string | null`; client plugin `usernameClient()`.

- [ ] **Step 1: Write the failing tests.** API: "deletes an account that has a username when the username is typed, not the made-up address". e2e: an admin creates an account, it signs in and reaches the chat; a wrong password shows "Wrong username or password."; a banned account shows "This account is suspended."
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3: Implement.** A form under the provider buttons with `Field` and `Input` (`autocomplete="username"`, `current-password`), submit "Sign in". Errors: 401 `signIn.wrongPassword`, banned (403) `signIn.suspended`, 429 `signIn.tooMany`. After success load `returnTo()` with `window.location.assign`. Account page shows and confirms with the username when set; `deleteAccount` compares with `COALESCE(username, email)`. Add `en` and `vi` texts and list the Vietnamese ones for the owner.
- [ ] **Step 4:** Run the tests, `pnpm test`, `pnpm exec playwright test accounts experience`, then update and look at the sign-in screenshots. Expected: pass.
- [ ] **Step 5:** Commit "Sign in on the chat site with a username".

### Task 5: Release and notes

**Files:**
- Modify: `apps/api/wrangler.jsonc` (production `SHOWS_SIGN_IN`), `docs/decisions.md`, `PROGRESS.md`

- [ ] **Step 1:** Set production `SHOWS_SIGN_IN` to `"true"`. Record in `decisions.md` that this replaces "no passwords" (2026-12-26) and hidden sign-in (#61).
- [ ] **Step 2:** Run the wrap-up skill; `pnpm lint typecheck test build` pass; `PROGRESS.md` stays within 60 lines and 5,000 bytes.
- [ ] **Step 3:** Commit "Show sign-in on the deployed site" and open the pull request with `Closes #85`. Do not deploy.
