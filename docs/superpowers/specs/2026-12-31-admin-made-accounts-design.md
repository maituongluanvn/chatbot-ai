# Accounts made by an admin (#85)

## Intent
The owner gives a login to a person who has no Google or GitHub sign-in. The owner calls it a
"guest user"; it is a normal account. In the code and the screens it is not a "guest", which
already means the anonymous visitor of #57.

## Goals
- Owners and admins (permission `users.edit`) create an account from a username.
- The person signs in on the chat site with username and password.
- The account has files, agents and projects. Per-user limits and suspend work as for any user.
- Admins can make a new password, which ends the account's sessions.

## Non-goals
Self sign-up, email, choosing or changing one's own password, any access to the admin site.

## Constraints
- The server makes the password (24 random bytes) and shows it once. Only that allows a fast hash
  (`hashPassword` in admin-accounts.ts); the Free plan cannot run a slow one. Nobody can set their own.
- Only `POST /api/auth/sign-in/username` is added to `AUTH_ROUTES`. Sign-up and password routes stay 404.
- A wrong username and a wrong password give the same answer. `/sign-in/*` stays limited to 10 a minute.
- Signing in this way moves an anonymous guest's chats into the account, as other sign-ins do.
- Creating an account and resetting a password write an audit row; the password is never logged.
- The migration only adds, so old and new code both work during a deploy.
- Every access check has a test that breaks it and a test of the allowed case.

## Approaches
1. **Better Auth username plugin (chosen).** Sessions, bans, limits and owner checks stay as they
   are. Needs new columns on `user`, and a made-up address such as `name@account.invalid`,
   because Better Auth requires an email. Screens show the username, never that address.
2. Email and password: no new columns, but the admin must type a real or invented email.
3. An own login route and session: a second sign-in system to secure. Rejected.

## Parts
- Admin site: "Create account" on the Users page, a dialog that shows the password once, and
  "New password" for these accounts.
- Chat site: the form on the sign-in page, in Vietnamese and English (the owner approves the texts).
- Release: set `SHOWS_SIGN_IN` to `true` for production. This also shows Google and GitHub there.

## Left to the builder
Username rules, component layout, names of routes and functions.
