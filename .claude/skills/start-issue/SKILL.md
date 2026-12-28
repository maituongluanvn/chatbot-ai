---
name: start-issue
description: Start or resume work on a GitHub issue of this project. The issue is the scope.
argument-hint: "[issue number]"
disable-model-invocation: true
---

# Start or resume an issue

Issue: $ARGUMENTS

If none is named, use "Next" in PROGRESS.md. If that names none either, ask the owner.

1. Read it with `gh issue view <n> --comments`. It is the scope: build what it asks and nothing more. If it has
   steps, build only the next one. If it needs another open issue first, say so and stop.
2. Run `git fetch`, then check the branch, `git log` and open pull requests for the issue. The owner merges and
   switches branches between sessions. Continue work that exists; otherwise branch as in CLAUDE.md "Working method".
3. Read the parts of `docs/decisions.md` you touch. Load `cloudflare-stack` for Worker code, `vue-ui` for screens.
4. Read the current docs for each API you use. Versions move fast in this stack.
5. Build in small steps, riskiest part first. Write each test with the code it covers, and commit at each working step.
6. Check every acceptance item of the issue and record what you ran and saw. An item you could not check goes to
   "Open tasks" in PROGRESS.md.
7. Run the `wrap-up` skill, then open the pull request.

Do not deploy to production or change Cloudflare Access without the owner's approval.
