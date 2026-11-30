# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-5 — SQLite and the overselling fix
**Branch:** `build-5` (from `main` @ `5973b0d`)

## Status

### What's Done

- [x] Build 6 committed on `build-6` (pending push)
- [x] `docs/build-7.md` restored from the `pre-cleanup` tag
- [x] `src/lib/password.js` — scrypt, random salt per password, constant-time compare
- [x] `src/lib/token.js` — HS256, refuses any alg but HS256, expiry, bearer parsing
- [x] `src/services/authService.js` — signup, login, me; same error and same timing
      for a wrong password and an unknown email
- [x] `src/http/guards.js` — `requireUser`, `requireRole`, ownership asserts
- [x] `src/http/authRoutes.js`, `src/http/routes.js` — token replaces `x-user-id`
- [x] `users` table gained `email UNIQUE COLLATE NOCASE`, `role`, salt and hash
- [x] Frontend: `session.js`, real-`fetch` `api.js`, `login.html`, `tickets.html`,
      `organizer.html`, session bar on every page
- [x] `test/auth.test.js` — 24 tests; `test/api.test.js` migrated to tokens
- [x] `scripts/browser-check-auth.js` — 17 checks covering the whole Build 7 story
- [x] `docs/api-examples.md` updated: signup, login, bearer tokens
- [x] AI-log entry for Build 7

### What's In Progress

- [ ] Commit Build 7 on `build-7` — waiting for approval
- [ ] Push and PRs for Builds 5, 6 and 7 — waiting for approval

### What's Next

1. Review, say commit
2. Build 8: restore `docs/build-8.md`, then refunds, waitlist, expiry

## Blockers / Risks

- [ ] **`build-5`, `build-6` and `build-7` are local only.** `main` is still at `5973b0d`.
- [ ] `docs/build-8.md` and `build-9.md` still absent; restore each when its build starts
- [ ] The `pre-cleanup` tag is the only copy of the later course material
- [ ] `capstone.md` is still untracked locally
- [ ] `TOKEN_SECRET` is optional in development: without it the server warns and
      generates a temporary secret, so every restart signs everyone out. A real
      deployment must set it.
- [ ] The checkout countdown is a page timer, not a server hold. Unpaid bookings do
      not expire until Build 8.

## Decisions Made

- **Harness tuned to the capstone, not the generic scaffold**: the bundled
  `create-harness.mjs` emits `npm install` and generic feature placeholders. This project
  has no dependencies, so verification is `npm run test` + `node --check` instead.
- **Features are the nine builds**, not invented sub-tasks, so `feature_list.json` mirrors
  the graded structure and dependencies match the course order.
- **`build-1` branch is the working base, not `main`**: `main` upstream is the finished
  reference solution. Starting from `main` would give away builds 2-9.
- **Harness files stay untracked for now**: committing them belongs in a `build-1` commit
  alongside the first AI-log entry, not as a side effect of setup.
- **Hard problems are scope boundaries**: overselling, refunds and waitlists are explicitly
  protected in `AGENTS.md` so an agent cannot stub them to make a milestone "pass".

## Files Modified This Session

- `AGENTS.md` — created
- `feature_list.json` — created, seeded with builds 1-9
- `progress.md` — created
- `session-handoff.md` — created
- `init.sh` — created

## Evidence of Completion

Build 7:

- [x] `npm test` -> `tests 160 / pass 160 / fail 0`
- [x] `npm run check:auth` -> **17/17** in headless Chrome: organizer signs up,
      creates an event, adds a tier, publishes, event appears publicly; attendee
      signs up, books, sees a countdown, declined card errors and retries, pays;
      "My tickets" shows only their booking; a second attendee sees none; an
      attendee is told the organizer page is not for them
- [x] `npm run check:ui` -> **14/14** (Build 6 checks migrated to real data)
- [x] `./init.sh` exit 0 (syntax, 160 tests, 14 + 17 browser checks, demo)
- [x] Every call in `docs/api-examples.md` re-verified with curl after the token
      change: signup, login, me, create, tier, publish, search, book, decline
      (402), pay (200), read own booking (200), stranger reads it (404), no token (401)
- [x] Mutation checks, 7 deliberate breaks, all caught:
      alg check removed, expiry check removed, signature check removed,
      attendee may create events, any organizer may edit any event,
      different messages for wrong password vs unknown email, fixed salt
- [x] A missing token and a too-short password no longer return 500; all 13
      DomainError codes have a status mapping

Build 6:

- [x] 14/14 browser checks; committed on `build-6` (not pushed)

Build 5:

- [x] 135/135; oversell 50 -> 1; committed on `build-5` (not pushed)

Builds 1-4:

- [x] Merged to `main` via PRs #1-#4

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
