# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-5 — SQLite and the overselling fix
**Branch:** `build-5` (from `main` @ `5973b0d`)

## Status

### What's Done

- [x] Build 7 committed on `build-7` (pushed, not merged)
- [x] `docs/build-8.md` restored from the `pre-cleanup` tag
- [x] `src/lib/clock.js` — a clock the code asks for, so tests control "now"
- [x] `src/domain/refundPolicy.js` — pure; 7 days 100%, 2 days 50%, else 0%,
      exact boundary favours the attendee, `Math.floor` on cents, `EVENT_STARTED`
- [x] Cancelling a paid booking: refund via the gateway, compare-and-set on the
      booking status so seats are released exactly once
- [x] `refunded_cents` column; `refund()` on the mock gateway with counters
- [x] `src/services/waitlistService.js` — join, offer, accept, expire; one open
      offer per tier; an offer really holds its seats
- [x] `src/jobs/maintenance.js` — expire unpaid holds, then offer freed seats;
      `startMaintenanceLoop` for the server
- [x] Routes: `POST /api/waitlist`, `GET /api/tiers/:id/waitlist`,
      `POST /api/tiers/:id/waitlist/accept`, `GET /api/bookings/:ref/refund-preview`
- [x] UI: refund amount shown before confirming; "Join waitlist" on sold-out tiers;
      offer countdown with Accept
- [x] `test/build8.test.js` — 31 tests; `test/api.test.js` updated for the new cancel rule
- [x] `scripts/browser-check-build8.js` — 15 checks; `npm run check:build8`
- [x] AI-log entry for Build 8

### What's In Progress

- [ ] Commit Build 8 on `build-8` — waiting for approval
- [ ] Push — waiting for approval

### What's Next

1. Review, say commit
2. Build 9: restore `docs/build-9.md`, then QR check-in, CI and security
3. The debugging exercise needs `docs/debugging-exercise.md` from the instructor

## Blockers / Risks

- [ ] **Build 8 is local only.** `build-7` is pushed; `main` is still at `5973b0d`.
- [ ] `docs/build-9.md` still absent; restore it when Build 9 starts
- [ ] `docs/debugging-exercise.md` is instructor-supplied and missing, so Build 8's
      "debugging exercise write-up" done-when item cannot be completed yet
- [ ] The `pre-cleanup` tag is the only copy of the later course material
- [ ] `capstone.md` is still untracked locally
- [ ] The maintenance loop only runs while the server is up; nothing expires while
      it is stopped, so a long outage means a burst of expiries on restart
- [ ] An expired offer drops that person from the queue. That is deliberate (the
      brief's "passes to the next person"), but it means a missed offer costs the
      place rather than delaying it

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

Build 8:

- [x] `npm test` -> `tests 191 / pass 191 / fail 0`
- [x] `npm run check:build8` -> **15/15** in headless Chrome: refund shown before
      confirming (₦2,000 at 100%), cancel reports the refund, sold-out tier marked
      and offers "Join waitlist", joining confirms a position, joining twice refused,
      an offer appears with a 15:00 countdown and an Accept button, accepting makes a
      booking
- [x] `npm run check:ui` -> 14/14, `npm run check:auth` -> 17/17 (no regressions)
- [x] `./init.sh` exit 0
- [x] Refund boundaries tested exactly: 7 days = 100%, 6d23h = 50%, 2 days = 50%,
      1d23h = 0%, plus flooring of a refund that does not divide evenly
- [x] Cancelling twice: refunded once, seats released once (sqlite AND memory)
- [x] Two simultaneous cancels: exactly one wins, refund once, seats once
- [x] Waitlist order A/B/C; offer held for A; expiry passes to B; expired accept
      gives OFFER_EXPIRED; an offer really holds its seats
- [x] Unpaid hold expires once, frees seats once, and paying it afterwards is refused
- [x] Mutation checks, 6 breaks: cancel releasing seats when it lost the race,
      refund boundary `>` instead of `>=`, `Math.round` instead of `Math.floor`,
      offer not holding seats, accept ignoring the deadline, expiry ignoring the
      hold window. The last one initially survived and a test was added for it.

## Not done

- [ ] The debugging exercise write-up: `docs/debugging-exercise.md` is supplied by
      the instructor and is not in the repo.

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
