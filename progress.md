# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-5 — SQLite and the overselling fix
**Branch:** `build-5` (from `main` @ `5973b0d`)

## Status

### What's Done

- [x] Build 4 merged to `main` (PR #4)
- [x] `docs/build-5.md` restored from the `pre-cleanup` tag
- [x] `src/db/schema.sql` — users, events, ticket_tiers, bookings, waitlist_entries,
      with PRIMARY KEY, FOREIGN KEY, UNIQUE, CHECK (`sold >= 0 AND sold <= capacity`)
- [x] `src/db/connection.js` — `node:sqlite`, `PRAGMA foreign_keys = ON` per
      connection, WAL for file databases, `inTransaction` helper
- [x] `src/repositories/sqlite.js` — same methods as `memory.js`, placeholders only,
      with `reserveSeats`/`releaseSeats`
- [x] `src/repositories/memory.js` — gained the same atomic reserve/release
- [x] `scripts/seed.js` — idempotent, `npm run seed`
- [x] `scripts/oversell-demo.js` — 50 buyers at 1 seat, shows before and after
- [x] `test/oversell.test.js` — 7 tests including the "fails without the fix" proof
- [x] 135 tests total
- [x] AI-log entries for Build 5 (two prompts)

### What's In Progress

- [ ] Commit on `build-5` — waiting for approval
- [ ] PR into `main` — waiting for approval

### What's Next

1. Review and say whether to commit
2. Build 6: restore `docs/build-6.md`, then the frontend on mock data

## Blockers / Risks

- [x] RESOLVED: the oversell bug found in Build 4 (present at service level,
      invisible over HTTP) is now reproduced deliberately and fixed atomically
- [ ] `docs/build-6.md` .. `build-9.md` still absent; restore each when its build starts
- [ ] The `pre-cleanup` tag is the only copy of the later course material
- [ ] `capstone.md` is still untracked locally
- [ ] `data/ticketing.db` is gitignored; a fresh clone needs `npm run seed` before
      `npm start` shows any events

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

Build 5:

- [x] `npm test` -> `tests 135 / pass 135 / fail 0`
- [x] `./init.sh` exit 0
- [x] `npm run oversell` before the fix: **50 successes, 50 booking rows, 1 seat**
      after the fix: **1 success, 49 SOLD_OUT, 1 booking row**
- [x] The `sold` column reads 1 in BOTH runs -- which is why the demo counts
      booking rows and why `CHECK (sold <= capacity)` cannot catch this bug
- [x] Test proves the fix is load-bearing: the racy path is run inside the same
      suite and asserts it oversells (`ok > 1`)
- [x] Mutation checks: dropping `AND sold + ? <= capacity` from the UPDATE fails
      the S08 tests; forcing the racy path fails 3 tests
- [x] Restart persistence: seed -> start -> restart -> 3 events present; book 2 ->
      restart -> `sold: 2` still there
- [x] `npm run seed` run twice in a row, no duplicate rows

Build 4:

- [x] `npm test` 128/128; every `api-examples.md` call curl-verified; PR #4 merged

Build 3:

- [x] `npm test` 102/102; real `/health` verified; PR #3 merged

Build 2:

- [x] `npm test` 41/41; PR #2 merged

Build 1:

- [x] demo + benchmark verified; PR #1 merged

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
