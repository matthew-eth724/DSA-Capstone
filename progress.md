# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-3 — Architecture, state machine and server skeleton
**Branch:** `build-3` (next; `main` @ `43b362b`)

## Status

### What's Done

- [x] Build 1 merged to `main` (PR #1)
- [x] `docs/build-2.md` restored from the `pre-cleanup` tag
- [x] S04 acceptance criteria written (the brief requires these come from the student)
- [x] `src/domain/sorting.js` — hand-written stable merge sort, no `Array.sort`
- [x] `src/domain/inventory.js` — `publishEvent`, `unpublishEvent`, `listEventSummaries`
- [x] `src/domain/eventSearch.js` — `filterEvents`, `sortEvents`, `searchEvents`
- [x] 41 tests in `test/{sorting,eventSearch,inventory}.test.js`
- [x] `npm test` script added to `package.json`
- [x] AI-log entries for Build 2

### What's In Progress

- [ ] Opening the `build-2` PR and merging it

### What's Next

1. Commit, push `build-2`, open PR into `main`, merge
2. Build 3: restore `docs/build-3.md`, then architecture, state machine, server skeleton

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

Build 2:

- [x] `npm test` → `tests 41 / pass 41 / fail 0` (3 files: sorting, eventSearch, inventory)
- [x] `./init.sh` exits 0 (Node gate, `node --check` on every file, tests, demo)
- [x] `npm run demo` still reproduces the Build 1 story (no regression)
- [x] `grep -rn "\.sort(" src/domain/` → no matches
- [x] Mutation checks — all five deliberate breaks were caught by the suite:
      unstable merge (2 failures), input mutation (1), `to` not covering the day (2),
      no title tie-break (2), publishing with no tiers (1)

Build 1:

- [x] `npm run demo` full expected sequence; `npm run benchmark` Map vs Array.find
- [x] `./init.sh` exit 0; harness validator 100/100
- [x] PR #1 merged

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
