# Club Desk — Combined Project Docs & Changelog

This document combines all Markdown files in the repository (`START-HERE.md`, `PS.md`, `README.md`, `DEVLOG.md`, `IDEAS.md`, `fixtures/meeting-notes.md`) and summarizes the fixes implemented so far.

---

## 1. Start Here (`START-HERE.md`)

**Requires Node.js 22.13 or newer.** In this folder, run `npm run check`. If it says `install Node LTS`, update Node and run the check again. Then run `npm start` and open [Club Desk](http://127.0.0.1:3000/).

Read [the problem statement](PS.md). **Build one meaningful improvement and explain who it helps and why you chose it.**

Use a demo account to look around. [README](README.md) covers the current workflow. [IDEAS](IDEAS.md) has optional directions.

---

## 2. Problem Statement (`PS.md`)

### Help student clubs run events with less guesswork

Student clubs plan events across group chats, meetings, and spreadsheets. As event day gets closer, secretaries and leads have to chase updates to find out what's ready, what's blocked, and who owns the next step. Volunteers can also be unsure what to do first or what counts as done.

### Your challenge

Choose one recurring problem in that workflow and build one meaningful improvement for the club members who face it. You may extend the supplied Club Desk starter, reuse parts of it, or build your own solution from scratch. All three approaches are judged by the same standard.

In your demo, show who has the problem, walk through a realistic club scenario, and explain what your solution makes easier or more reliable.

You could turn meeting notes into task drafts, flag a venue conflict, give volunteers clearer next steps, or pursue a different problem you can explain. AI is optional.

---

## 3. README (`README.md`)

Club tasks kept getting lost in the group chat. I made this board to keep the event dates, owners, and updates in one place.

Run `npm run check` and then `npm start`. Open [Club Desk](http://127.0.0.1:3000/) and try one of the demo accounts. The first run loads three events into a local SQLite file. No packages to install.

Secretaries and leads can create events and add tasks. The sample tasks already have a few owners. Sign in as one of them to leave evidence or report what’s blocking their task. The activity tab keeps those updates. New tasks show up as unassigned.

- `public/` has the board and sign-in page.
- `src/` has the server, sign-in, and SQLite setup.
- `fixtures/` has the sample board and the meeting notes.

Set `PORT` for a different port. To open an alternate fixture, point `CLUB_FIXTURE` to a JSON file and set `CLUB_DB` to a new SQLite path or `:memory:`. The file uses the same shape as `fixtures/club.json`.

I left [notes](DEVLOG.md) and [ideas](IDEAS.md) for later.

---

## 4. Devlog (`DEVLOG.md`)

### Rohan’s notes

- 9 Oct 2026. I tried a shared sheet, but I kept missing updates people had posted in chat.
- 20 Oct 2026. I added the task board. Seeing dates and owners together is already better than scrolling through the group.
- 3 Nov 2026. Aditi can sign in now and put a blocker on her own task. The entry shows up in activity.
- 11 Nov 2026. I left the owners from the sample board in place. There’s nowhere to pick a volunteer for a new task yet. I can see submitted updates, but there’s no actual sign-off screen.
- 18 Nov 2026. Winter Build Day kept saying the venue was holding us up even while the header said “Ready.” The percentage looked high for how little we’d signed off.
- 26 Nov 2026. I added a facilities update near the date boundary to see what the activity tab would do. It showed up under the previous day for me. I also left the raw meeting notes in the fixtures folder.

---

## 5. Ideas (`IDEAS.md`)

### Things I’d try next

- Pull rough task drafts out of the meeting notes with rules or a model. Let a lead check the drafts before adding them.
- Make the readiness number something we’d actually use when deciding whether to go ahead.
- Warn us when two events need the same room or volunteer, or when an important deadline looks at risk.
- Let the secretary invite a new member to the board.

---

## 6. Raw Meeting Notes (`fixtures/meeting-notes.md`)

### Winter Build Day
We agreed to 60 seats. Aditi says Seminar Hall B is tentatively held. The facilities office still needs to send the booking confirmation. Rohan can design the poster by Dec 21, but don't publish it until the room is confirmed. Meera sent the registration form to Ananya for review. Nobody volunteered to own the accessibility check.

### Canva Workshop
Aditi will check computer lab availability by Dec 25. Meera can draft the registration form, but the speaker hasn't shared their final topic. Rohan said "I can help with slides if someone sends the outline." Speaker confirmation belongs to Ananya.

### Project Showcase
Ask departments for five demos each. Dev is drafting the judging criteria. Depending on how many projects come in, we might need a second room. No deadline was agreed for the room decision.

---

## 7. Changes Made So Far (Detailed)

### A. Activity Date Formatting (`Asia/Kolkata`) & Frontend Stability (`public/app.js`)
- **Separated Date-Only vs. Timestamp Formatting:**
  - Kept `displayDay()` (`Intl.DateTimeFormat('en-IN', { ..., timeZone: 'UTC' })`) strictly for date-only `YYYY-MM-DD` strings (`event.day`, `task.due`), so due dates never shift across timezones.
  - Added `displayActivityTime()` (`Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })`) and applied it to `entry.created_at` in the Activity feed.
  - **Result:** `2026-12-16T18:45:00.000Z` (which is `00:15 IST` on Dec 17) now displays as `17 Dec 2026, 12:15 am` instead of `16 Dec 2026`.
- **Guarded Optional Notes-Import DOM References:**
  - Guarded `#import-notes`, `#notes-dialog`, `#close-notes`, `#load-sample`, and `#notes-form` lookups in `public/app.js` so the workspace loads cleanly without `null.addEventListener` errors when those elements are absent from `public/index.html`.

### B. Honest Event Readiness Calculation (`src/planner.mjs`, `public/index.html`, `public/app.js`, `public/style.css`)
- **Approved-Only Progress:**
  - Updated `buildProgress(tasks)` so **only `'approved'`** tasks count toward the readiness percentage (`'submitted'`, `'open'`, `'blocked'`, and `'changes_requested'` do not count).
- **Accurate Status & Human-Readable Reason:**
  - Added `todayInKolkata()`, `plural()`, and `buildReadiness(tasks, today)` in `src/planner.mjs`:
    - **Zero-task events:** Safely returns `{ progress: 0, status: 'In planning', reason: 'No tasks added yet.' }` (no division by zero).
    - **`At risk`:** Triggered if any `essential` task is `blocked`, unassigned (`!owner_id`), or overdue (`task.due < today` in `Asia/Kolkata`) and not `approved`.
    - **`Ready`:** Triggered only when all `essential` tasks are `approved` and **no** task is `blocked`.
    - **`In planning`:** All other states (e.g., essential tasks still open/submitted/changes-requested, or non-essential tasks blocked).
    - **Reason string:** `getEvent()` now returns `reason` (e.g. `"4 of 10 approved. 1 essential task blocked."`).
- **UI Synchronization:**
  - Added `<span id="readiness-reason"></span>` inside the Readiness card in `public/index.html`, styled in `public/style.css`.
  - Updated `render(data)` in `public/app.js` to display `reason` and apply `.pill.blocked` (red) for `'At risk'`, `.pill.approved` (green) for `'Ready'`, and `.pill.open` for `'In planning'`.
  - **Before vs. After (Winter Build Day):** Changed from `90% · Ready` to `40% · At risk · "4 of 10 approved. 1 essential task blocked."`.

### C. Task Approval & Review System (`src/store.mjs`, `src/planner.mjs`, `src/server.mjs`, `public/app.js`, `public/index.html`, `public/style.css`)
- **Database Schema & Safe Migration (`src/store.mjs`):**
  - Updated `tasks.status` `CHECK` constraint to `('open','blocked','submitted','changes_requested','approved')`.
  - Added a separate `feedback TEXT NOT NULL DEFAULT ''` column on `tasks` so review feedback never overwrites owner evidence/blocker notes (`note`).
  - Added an idempotent, transaction-wrapped table-rebuild migration (`tasks_new` -> copy rows -> `DROP TABLE tasks` -> `ALTER TABLE tasks_new RENAME TO tasks` -> recreate `tasks_by_event` index) that preserves all existing events, people, tasks, and activity rows on older SQLite databases.
- **Backend Review Endpoint & Rules (`src/planner.mjs`, `src/server.mjs`):**
  - Added `reviewTask(id, actor, { decision, feedback })` and `POST /api/tasks/:id/review`:
    - Only `Secretary` and `Event lead` (`manages(actor)`) can review (`403` otherwise).
    - Managers cannot review tasks they own (`403`).
    - Only `'submitted'` tasks with an assigned `owner_id` can be reviewed (`409` otherwise).
    - `decision: 'approve'` sets `status = 'approved'` (never auto-approved) with optional feedback.
    - `decision: 'changes'` requires non-empty `feedback` (`400` if blank) and sets `status = 'changes_requested'`.
    - Logs `'approved'` or `'changes_requested'` to `activity` with UTC ISO timestamps.
- **Frontend Review & Resubmission UI (`public/app.js`, `public/index.html`, `public/style.css`):**
  - Added `Changes requested` to `labels`, `#task-filter`, and yellow `.pill.changes_requested` / `.task-feedback` styles.
  - Task owners see `Review feedback` in the task dialog and can click **Resubmit work** after `changes_requested`.
  - Managers see **Approve** and **Request changes** actions when opening another member's `submitted` task.

### D. Task Assignment & Reassignment (`src/planner.mjs`, `src/server.mjs`, `public/app.js`, `public/style.css`)
- **Backend (`src/planner.mjs`, `src/server.mjs`):**
  - Added `resolveOwner(ownerId)` validating `ownerId` against `people` (`400` if invalid).
  - Updated `createTask()` to accept optional `ownerId` and log `'assigned'` (`"Assigned to <Name>"`) when assigned.
  - Added `assignTask(actor, taskId, ownerId)` and `POST /api/tasks/:id/assignment`:
    - Only `Secretary` and `Event lead` (`403` otherwise).
    - Only `'open'` or `'changes_requested'` tasks can be reassigned (`409` on `'submitted'` / `'approved'`).
    - Empty `ownerId` unassigns the task (`owner_id = NULL`).
    - Logs `'assigned'`, `'reassigned'`, or `'unassigned'` to `activity` with UTC ISO timestamps.
- **Frontend (`public/app.js`, `public/style.css`):**
  - Added `ownerSelect()` helper (built with `document.createElement` and `new Option`, no `innerHTML`).
  - Added **Assign to** dropdown in **Add task** dialog and **Assign owner / Reassign owner** action in the task detail dialog for managers.
  - Displayed **`Unassigned`** as a grey `.pill.unassigned` badge in the task table and flagged unassigned essential tasks as **`Essential · Needs owner`** (`.essential-unassigned`).

### E. Task Soft Delete (`src/store.mjs`, `src/planner.mjs`, `src/server.mjs`, `public/app.js`)
- **Database (`src/store.mjs`):**
  - Added nullable `deleted_at TEXT` and `deleted_by TEXT REFERENCES people(id)` columns to `tasks` (both in initial schema, table rebuild migration, and `ALTER TABLE` backfill for existing DBs).
- **Backend (`src/planner.mjs`, `src/server.mjs`):**
  - Added `deleteTask(actor, taskId, reason)` and `POST /api/tasks/:id/delete`:
    - Only `Secretary` and `Event lead` (`403` otherwise).
    - Missing task -> `404`; already deleted -> `409`; `'approved'` task -> `409`.
    - Sets `deleted_at` (UTC ISO) and `deleted_by`, and logs `'deleted'` with optional `reason` to `activity`.
  - Excluded soft-deleted tasks (`deleted_at IS NULL`) from `listEvents()`, `getEvent()`, `buildProgress()`, `buildReadiness()`, `assignTask()`, `updateTask()`, and `reviewTask()` so counts and readiness update immediately while preserving activity history.
- **Frontend (`public/app.js`):**
  - Added manager-only **Delete task** action with an inline confirmation step (optional reason + **Confirm delete** button) for non-approved tasks; closes the modal and refreshes the board snapshot immediately.

### F. Meeting-Notes Importer (`public/notes.js`, `public/index.html`, `public/app.js`, `public/style.css`, `src/server.mjs`)
- **Pure Rule-Based Parser (`public/notes.js`):**
  - Extracted `draftsFromNotes(notes, snapshot)` and `SAMPLE_NOTES` into a shared ES module served at `/notes.js` in `src/server.mjs`.
  - Parses task drafts offline (no LLM or network calls): matches team member names (`ownerId`), parses `by <Month> <Day>` due dates (defaulting to `event.day` with a flag when missing), detects essential keywords (`must`, `essential`, `critical`, `venue`, `required`), flags tentative/conditional/duplicate items, skips non-task sentences into `skipped`, and returns `{ drafts: [], skipped: [] }` for empty input.
- **UI & Approval Flow (`public/index.html`, `public/app.js`, `public/style.css`):**
  - Added manager-only **Import notes** button (`#import-notes`) and `<dialog id="notes-dialog">` (`#notes-form`, `#notes-text`, `#close-notes`, `#notes-status`, `#draft-list`). *(Note: `#load-sample` button was removed per user request so users paste notes directly.)*
  - Each draft card renders editable title, owner `<select>`, due date input, essential checkbox, and **Approve** / **Discard** buttons (using `textContent`, no `innerHTML`).
  - Nothing is auto-created: clicking **Approve** disables the button against double-clicks, calls `POST /api/events/:id/tasks` with `ownerId`, refreshes the board & readiness, and removes the card from the draft list.

### G. Rule-Based Planning Assistant (`src/planner.mjs`, `src/server.mjs`, `public/index.html`, `public/app.js`, `public/style.css`)
- **Backend (`POST /api/assistant`):**
  - Added `askAssistant(eventId, actor, question, today)` in `src/planner.mjs` and `POST /api/assistant` in `src/server.mjs` (requires valid session cookie, excludes soft-deleted tasks).
  - Supports 4 deterministic intents (via exact prompt or keyword matching):
    - **`risk`** (`risk`, `blocked`, `overdue`, `unassigned`): blocked essential tasks, unassigned essential tasks, overdue tasks (`due < today` UTC), and days remaining until `event.day`.
    - **`review`** (`review`, `submitted`, `approve`, `sign-off`): submitted tasks and their owners.
    - **`today`** (`today`, `first`, `priority`, `next`, `urgent`): top 3–5 prioritized tasks (blocked essential -> unassigned essential -> overdue -> review pending -> due soon).
    - **`workload`** (`workload`, `overloaded`, `who`, `busy`): active task counts (`open`, `blocked`, `changes_requested`) per member, sorted highest first.
  - Unknown questions return `"Try one of these questions:"` and the 4 supported options.
- **Frontend (`#assistant`):**
  - Renamed header button to **Planning assistant** (`#ask-ai`).
  - Added 4 quick-question buttons (`What is at risk?`, `What needs review?`, `What to do today?`, `Team workload`), free-text input, clickable task items (clicking opens that task's detail dialog), and the `"Based on this event's task data."` footer note.

### H. "Needs Your Action" Panel & Bug Fixes (`#7`, `#10`, `#12`)
- **Backend (`GET /api/me/actions` in `src/planner.mjs`, `src/server.mjs`):**
  - Added `myActions(actor)` computing actionable tasks across all non-deleted events:
    - For all users: tasks assigned to `actor.id` with status `'open'` (`Assigned to you`), `'changes_requested'` (`Changes requested` + `feedback`), or `'blocked'` (`Blocked`).
    - For managers (`Secretary`, `Event lead`): other members' `'submitted'` tasks (`Needs your review`) and unassigned `essential` tasks (`Needs an owner`).
- **Frontend (`public/index.html`, `public/app.js`, `public/style.css`):**
  - Added `#needs-action` panel above the event board with `#action-count` and `#action-badge` in the top bar; clicking an item switches to its event and opens its task dialog; shows tick icon + `"You're all caught up."` when count is `0`; refreshes after every mutation/draft approval.
  - **Bug #7 (Empty events):** `openWorkspace()` checks `eventsCache.length` and renders `"No events yet."` (`#no-events`) with a **Create event** button for managers instead of crashing on `events[0].id`.
  - **Bug #10 (Bodyless logout):** Removed `await readJson(request)` from `POST /api/logout` in `src/server.mjs` so bodyless `POST /api/logout` returns `200 { signedOut: true }` and clears the cookie.
  - **Bug #12 (Modal cleanup):** `showLogin()` closes `#editor`, `#notes-dialog`, and `#assistant` if open.

### I. Full UI Redesign, WCAG AA Contrast, Two-Panel Login & Light/Dark Mode (`public/index.html`, `public/style.css`, `public/app.js`)
- **Two-Panel Login Screen (`#login`):**
  - Desktop (`>= 900px`) split view: deep navy gradient left panel (`.login-cover`) with radial glows, `"Club Desk"` brand, headline `"Run your club events with less guesswork."`, 4 feature cards with inline SVG icons (`Meeting notes to tasks`, `Clear ownership`, `Honest readiness`, `Built-in review & activity`), and an inline SVG readiness preview illustration; right panel (`.login-panel`) with centered `.login-card`, `46px` inputs, `48px` primary Sign in button, and 3 equal-width demo account chips.
- **Dashboard & Components:**
  - Deep navy (`#0F1B3D`) sidebar with `#1D4ED8` active event highlight and `#93B4FF` left accent bar, sticky glass event header, circular `conic-gradient` Hero Readiness ring (`--pct`, `--ring-track: #D5DBE8`, green/red/indigo status colors, `"N days to event"` chip), 3 metric cards with SVG icons, deterministic 8-color initials avatars (`.avatar-c0`..`.avatar-c7`), status dot pills, `Essential` lightning badge, red `overdue` tag, vertical color-coded Activity timeline, stacked mobile task cards (`< 820px`), and bottom-sheet dialogs (`< 540px`).
- **WCAG AA Color & Contrast:**
  - Light theme palette (`#EEF1F7` bg, `#FFFFFF` surface, `#0B1220` ink `18.72:1`, `#334155` secondary `10.35:1`, `#5B6578` muted `5.87:1` / `5.19:1`, `#6B7488` placeholder `4.69:1`, `#1D4ED8` primary `6.70:1`, and all 6 status pills `6.37:1`–`8.40:1`).
- **Light / Dark Mode Toggle:**
  - Added synced `[data-theme-toggle]` buttons on both the **login page** (`.login-toolbar`) and **workspace top bar** (`#theme-toggle`) with sun/moon inline SVG icons, `:root[data-theme="dark"]` / `:root:not([data-theme="light"])` CSS variables, and `localStorage` (`clubdesk-theme`) persistence.
- **Strict CSP Compliance:** Zero inline `style=""` attributes, `<style>` blocks, `innerHTML`, or external CDNs/fonts (only `style.setProperty('--pct', ...)` for the readiness ring).

### J. Project Overview: Architecture, Roles, Routes & Tests
- **Stack:** Node.js `>=22.13.0` (tested on `Node 26.15.0`), built-in `node:sqlite`, vanilla HTML/CSS/ES modules, zero npm dependencies.
- **Demo Accounts (`<id>@club.test` / `clubdesk-demo`):**
  - Managers (`Secretary` / `Event lead`): `riya` (Secretary), `ananya` (Event lead).
  - Team members: `aditi` (Operations), `meera` (Registration), `rohan` (Design and outreach), `dev` (Technical coordinator).
- **Database Tables (`src/store.mjs`, `src/auth.mjs`):**
  - `events`, `people`, `tasks` (with `status` in `open | blocked | submitted | changes_requested | approved`, `feedback`, `deleted_at`, `deleted_by`), `activity`, `accounts`, `sessions`.
- **API Endpoints (`src/server.mjs`):**
  - `GET /api/session`, `GET /api/me/actions`, `POST /api/login`, `POST /api/logout`
  - `GET /api/events`, `POST /api/events`, `GET /api/events/:id`, `POST /api/events/:id/tasks`
  - `POST /api/tasks/:id`, `POST /api/tasks/:id/submission`, `POST /api/tasks/:id/assignment`, `POST /api/tasks/:id/review`, `POST /api/tasks/:id/delete`
  - `POST /api/assistant`
- **Automated Test Suite (`package.json` `"test": "node --test test/*.test.mjs"`):**
  - `npm.cmd run check` (`node src/check.cjs`): `Node 26.15.0` (passed)
  - `npm.cmd test`: **50 / 50 tests passing** (`0` failed, `0` skipped) across 7 test files:
    - `test/readiness-dates.test.mjs` — approved-only progress, zero-task events, blocked/unassigned/overdue essential tasks, all-approved `Ready`, non-essential blocked `In planning`, all 3 seeded events, IST vs UTC date formatting, DOM/CSS consistency.
    - `test/review.test.mjs` — non-manager `403`, self-review `403`, unassigned/non-submitted `409`, blank feedback `400`, `changes_requested` -> resubmit -> `approved` flow, legacy SQLite migration.
    - `test/assignment.test.mjs` — `createTask` with valid/invalid `ownerId`, non-manager `403`, assign/reassign/unassign, `409` on `submitted`/`approved`.
    - `test/delete.test.mjs` — non-manager `403`, unknown ID `404`, approved task `409`, soft delete updates readiness & `task_count`, `'deleted'` activity log, UTC `deleted_at`, re-delete `409`.
    - `test/importer.test.mjs` — rule-based `draftsFromNotes`, owner matching, essential keyword detection, non-task skipping, empty/random text handling, unassigned essential task creation, empty due `400`, HTML ID checks.
    - `test/assistant.test.mjs` — `risk`, `review`, `today`, `workload`, unknown question suggestions, soft-deleted task exclusion, `401` logged-out auth check, UI element checks.
    - `test/actions.test.mjs` — `myActions` member/manager filtering, self-submitted exclusion, deleted exclusion, HTTP end-to-end `/api/me/actions` (`401`/`200`) and bodyless `POST /api/logout` (`200`), empty-events & dialog-close checks.

---

## 8. Final Implementation Checklist & Scope Notes

- **Done:**
  - Honest event readiness (`approved`-only percentage, `At risk` / `Ready` / `In planning`, human-readable reason)
  - Activity dates formatted in `Asia/Kolkata` while keeping due dates in `UTC`
  - Task approval & review system (`POST /api/tasks/:id/review`, `changes_requested` status, separate `feedback` column, owner resubmission)
  - Task assignment & reassignment (`createTask` `ownerId`, `POST /api/tasks/:id/assignment`, grey `Unassigned` badge, `Essential · Needs owner` flag)
  - Blocker reporting & unblocking/resubmitting flow
  - Task soft delete (`deleted_at`, `deleted_by`, `POST /api/tasks/:id/delete`, inline confirmation, excluded from counts/readiness)
  - Rule-based meeting-notes importer (`public/notes.js`, `Import notes` dialog, `Approve` / `Discard` per draft)
  - Rule-based planning assistant (`POST /api/assistant`, `risk` / `review` / `today` / `workload`, clickable task items)
  - In-app **"Needs your action"** panel (`GET /api/me/actions`, header badge, `"You're all caught up."` empty state)
  - Bug fixes: `#7` empty events safe handling in `openWorkspace()`, `#10` bodyless `POST /api/logout`, `#12` closing `#assistant` and `#notes-dialog` in `showLogin()`
  - Full UI redesign: two-panel feature-rich login with illustration, deep-navy sidebar, circular readiness ring, 8-color avatars, WCAG AA contrast, responsive mobile layout, and Light / Dark mode toggle on both login and workspace
- **Not done on purpose:** rate limiting, shared demo password, HTTPS Origin handling, conflict radar.



