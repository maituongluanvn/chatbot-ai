# Admin pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Rename Audit to Logs, merge Team into Users, filter guests, and redraw Models.

**Architecture:** Almost all in `apps/admin`. One server change: a `kind` filter and `isGuest` on users, and no admin role for guests.

**Tech Stack:** Vue 3, Hono, Zod, D1, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-admin-pages-design.md`

## Global Constraints

- One issue, branch and pull request each: Logs, Users, Models. #86 is merged, so start from `origin/master`; #89 and #90 stack on the branch before while it is open.
- Admin routes only in `AdminApi`; permissions stay as they are.
- `DESIGN.md` tokens and `packages/ui` components. 390px and 1280px, light and dark, keyboard, axe.
- Screen texts say "Guest" for anonymous visitors.

## Review Focus

- An old bookmark to `/team` or `/audit` still lands on the right place (Tasks 1, 3).
- Support opens `/users?tab=team`: sees Chat users, no Team tab, no team request (Task 3).
- The filter changes while "Show more" is loading: no mixed list (Task 2).
- The menu on the last row at 390px stays on screen and closes with Escape (Task 4).
- A failed test while the row is closed is still visible (Task 4).

---

### Task 1: Logs (#88)
**Files:** rename `pages/AuditPage.vue` to `pages/LogsPage.vue`; `main.ts`, `AdminLayout.vue`; `tests/e2e/{admin,experience,screenshots}.spec.ts`; screenshots.
**Interfaces:** Produces: route `/logs` (permission `audit.view`), `/audit` redirects to it.
- [ ] Change the e2e tests to "Logs" and `/logs`, plus "/audit leads to /logs". Run `pnpm exec playwright test admin`: FAIL.
- [ ] Rename the page, its title and nav label (description "Every change on this site, newest first." stays). The API route stays `/api/admin/audit`.
- [ ] Rerun: PASS. Commit "Call the Audit page Logs".

### Task 2: Guests on the server (#89)
**Files:** `packages/shared/src/admin.ts`, `apps/api/src/admin-users.ts`, `admin-users.test.ts`.
**Interfaces:** Produces: `UserQuerySchema.kind: "all" | "accounts" | "guests"` (default `"all"`); `AdminUser.isGuest: boolean`.
- [ ] Tests: "lists only guests or only accounts, also across pages"; "never makes a guest an admin" (409, role unchanged, no audit row); "still makes an account an admin". Run `pnpm --filter api exec vitest run src/admin-users.test.ts`: FAIL.
- [ ] Filter on `COALESCE(u.is_anonymous, 0)` in `listUsers`. In the role write add `AND (?1 = 'user' OR COALESCE(is_anonymous, 0) = 0)`; the error says "A guest cannot be an admin." and the last-admin message stays for that case.
- [ ] Rerun: PASS. Commit "Filter guests and keep them from the admin role".

### Task 3: Users page with two tabs (#89)
**Files:** `pages/UsersPage.vue` (tabs only), new `components/ChatUsers.vue` and `components/TeamMembers.vue` (today's two pages), delete `pages/TeamPage.vue`; `main.ts`, `AdminLayout.vue`, `lib/api.ts`; e2e specs and screenshots.
**Interfaces:** Consumes Task 2. `fetchUsers(search: string, after: string | null, kind: UserKind)`.
- [ ] e2e: "filters guests, and offers them no admin role"; "the Team tab adds a person"; "/team leads to the Team tab"; "support has no Team tab". Run: FAIL.
- [ ] `Tabs` from `packages/ui` with the tab in `?tab=team`; a `Select` labelled "Show" for the kind; hide "Make admin" when `isGuest`; drop repeated IDs when "Show more" appends.
- [ ] Rerun, look at both widths and themes, update screenshots. Commit "Put the team on the Users page".

### Task 4: Models page (#90)
**Files:** `pages/ModelsPage.vue`, `components/ModelCard.vue` renamed `ModelRow.vue`, new `components/RowMenu.vue`; e2e specs and screenshots.
**Interfaces:** `RowMenu` props `{ label: string }`, default slot of buttons; `ModelRow` keeps the props and emits of `ModelCard`.
- [ ] e2e: "shows models in two groups with their actions in a menu" (headings "In use" and "Off"; menu "More for Gemma 4 26B"; Escape closes it and returns focus); update the existing model tests to open the menu. Run: FAIL.
- [ ] Row: name and ID, state, latest test, price, "Edit", menu (Test, Set as default, Enable or Disable, Delete, as `ModelCard` decides today). Opening the row shows fallback and limits. Rows split by hairlines.
- [ ] Rerun, `pnpm exec playwright test admin experience`, check both widths and themes, update screenshots. Commit "Show models as rows".

After each issue: `pnpm lint`, `typecheck`, `test`, `build`, wrap-up, push, pull request. After the last: one fresh review of the three.
