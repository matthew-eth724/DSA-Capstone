# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-5 — SQLite and the overselling fix
**Branch:** `build-5` (next; `main` @ `591eca3`)

## Status

### What's Done

- [x] Build 3 merged to `main` (PR #3)
- [x] `docs/build-4.md` restored from the `pre-cleanup` tag
- [x] `src/domain/validation.js` — shared input rules, extracted from `inventory.js`
      so services reuse them instead of copying
- [x] `src/repositories/memory.js` — async repository, clones in and out
- [x] `src/services/eventService.js` — create, add tier, publish, unpublish, search
- [x] `src/services/bookingService.js` — book, pay, cancel
- [x] `src/lib/mockPaymentGateway.js` — deterministic, card ending 0002 declines
- [x] `src/http/routes.js` — 10 routes, no business rules
- [x] `docs/api-examples.md` — a curl example for every call
- [x] 128 tests, `test/api.test.js` starting the real server on a free port
- [x] AI-log entry for Build 4

### What's In Progress

- [ ] Opening the `build-4` PR and merging it

### What's Next

1. Commit, push `build-4`, open PR into `main`, merge
2. Build 5: restore `docs/build-5.md`, move to SQLite, reproduce the oversell

### Open question carried into Build 5

The oversell bug **is** present but does not reproduce over HTTP at 20 concurrent
requests (only 1 succeeds). It reproduces reliably when `bookingService.book()` is
called directly: 20 of 20 succeed for 1 seat and `sold` still reads 1. So the API is
serialising requests somewhere. Build 5 must find out where, because the fix has to
be at the database, not by relying on that serialisation.

## Blockers / Risks

- [x] RESOLVED: `docs/build-2.md` was missing; restored from `pre-cleanup`
- [ ] `docs/build-3.md` .. `build-9.md` are still absent — each must be restored from
      the `pre-cleanup` tag when its Build starts
- [ ] The `pre-cleanup` tag is the only copy of the later course material. Do not
      delete it or `git gc` it away.
- [ ] `capstone.md` is still untracked locally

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

Build 4:

- [x] `npm test` -> `tests 128 / pass 128 / fail 0`
- [x] `./init.sh` exit 0
- [x] Every call in `docs/api-examples.md` curl-verified against a live server:
      create 201, tier 201, publish 200, search 200 (x4 query forms),
      book 201, decline 402, pay 200, read 200, cancel 200
- [x] Error paths verified by hand: `PAYMENT_DECLINED` 402, stranger pays 404,
      double pay 409 `INVALID_TRANSITION`, cancel-paid 409 `INVALID_STATE`,
      bad JSON 400 `BAD_JSON`, missing `x-user-id` 400 `VALIDATION`
- [x] Mutation checks, all five caught on the first pass:
      declined card treated as success, anyone may pay, cancel a paid booking,
      charge before the already-paid check, cancel does not release seats
- [x] Oversell status recorded honestly: present at the service level
      (20/20 succeed for 1 seat), not reproducible through HTTP at concurrency 20

Build 3:

- [x] `npm test` 102/102; `./init.sh` exit 0; real `/health` verified; PR #3 merged
      (three test gaps found by mutation and closed)

Build 2:

- [x] `npm test` 41/41; `./init.sh` exit 0; PR #2 merged

Build 1:

- [x] `npm run demo` + benchmark verified; PR #1 merged

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
