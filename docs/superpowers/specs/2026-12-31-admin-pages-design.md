# Admin pages: Logs, Users with Team, Models

## Intent
The admin site is hard to scan. Guests (anonymous visitors, #57) fill the Users list and are
offered an admin role they cannot use. Each model is a tall card with up to five buttons.

## Goals
- Audit becomes Logs at `/logs`, with the same change history. Server logs are #87, not now.
- Users has two tabs: "Chat users" and "Team". Team keeps its permission (`team.manage`) and its
  separate accounts; `/team` leads to the tab.
- Chat users filter: All, Accounts, Guests. A guest has no "Make admin", and the server refuses it.
- Models: one row per model, grouped "In use" and "Off", with a `⋯` menu; fallback and limits show
  when a row is opened. Every action of today stays.
- A new account no longer shows twice after "Show more".

## Non-goals
Server logs, any change to permissions or to what the model actions do, restyling other pages.

## Approaches (models page)
1. **Rows with a menu (chosen).** Compact and scannable. Needs a small menu component.
2. A table: dense, but poor at 390px.
3. Smaller cards: little work, still a card per model.
