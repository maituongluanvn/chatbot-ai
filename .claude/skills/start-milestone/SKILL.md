---
name: start-milestone
description: Start or resume a milestone of this project, such as M0 or M3.
argument-hint: "[M0-M9]"
disable-model-invocation: true
---

# Start or resume a milestone

Milestone: $ARGUMENTS

If no milestone is named above, use the one under "Now" in PROGRESS.md.

1. Read `docs/milestones/<milestone>.md` in full. It is the scope: build what it lists
   and nothing from later milestones.
2. Check that earlier milestones are done in PROGRESS.md. M4 and M5 may run in either
   order after M3, and M8 does not wait for the open live checks of M2 to M7. If one is not
   done, say so and stop.
3. Run `git fetch`, then look at the branch, `git log` and any open pull request. The owner
   merges and switches branches between sessions, so do not assume the last branch is still
   checked out. If work exists, continue it from "Open tasks" in PROGRESS.md. Otherwise
   branch from `origin/master` as `claude/<issue>-<slug>`, using the issue the owner
   named or the one in the milestone file. If there is none, ask the owner, then create
   one with `gh issue create` before branching. Never open a pull request without an issue.
4. Load the skills that fit: `cloudflare-stack` for Worker code, `vue-ui` for screens.
5. Read the current docs for each API the milestone uses. Package versions move fast in
   this stack.
6. Set the milestone to "in progress" in PROGRESS.md.
7. Build in small steps, riskiest part first. Write each listed test with the code it
   covers, and commit at each working step. End every commit message with
   `Refs #<issue>`.
8. Go through every "Tests" and "Done when" item. Record what you ran and what
   happened. An item you could not check stays in "Open tasks".
9. Run the `wrap-up` skill, then open one pull request for the milestone. Title ends
   with `(#<issue>)`. The body says `Closes #<issue>` if this pull request finishes
   the issue, or `Refs #<issue>` if it is one step of several (like "step 1 of 3").

Do not deploy to production or change Cloudflare Access without the owner's approval.
