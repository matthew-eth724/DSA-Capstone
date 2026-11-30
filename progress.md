# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-5 — SQLite and the overselling fix
**Branch:** `build-5` (from `main` @ `5973b0d`)

## Status

### What's Done

- [x] Build 5 committed on `build-5` (pending push)
- [x] `docs/build-6.md` restored from the `pre-cleanup` tag
- [x] `public/js/ui.js` — `el()`, `clear()`, `formatMoney()` (one place for prices),
      `formatDateTime()`, `startCountdown()`
- [x] `public/js/mockData.js` — 4 published events, one fully sold out, one
      with a sold-out VIP tier, one free
- [x] `public/js/api.js` — the only data access; pages never call `fetch`
- [x] `public/js/pages/home.js` — search, city, max price, sort
- [x] `public/js/pages/event.js` — tiers, quantity picker, checkout, countdown
- [x] `public/index.html`, `public/event.html`, `public/css/styles.css`
- [x] `scripts/browser-check.js` + `scripts/check-ui.js` — real Chrome via CDP,
      `npm run check:ui`, 12 checks
- [x] `init.sh` now runs the browser checks when Chrome is present
- [x] AI-log entry for Build 6

### What's In Progress

- [ ] Commit Build 6 on `build-6` — waiting for approval
- [ ] Push and PR for Builds 5 and 6 — waiting for approval

### What's Next

1. Review, say commit
2. Build 7: restore `docs/build-7.md`, then login, roles and connecting the
   frontend to the real API (only `public/js/api.js` should need to change)

## Blockers / Risks

- [ ] **`build-5` is committed but not pushed.** `main` is still at `5973b0d`.
- [ ] `docs/build-7.md` .. `build-9.md` still absent; restore each when its build starts
- [ ] The `pre-cleanup` tag is the only copy of the later course material
- [ ] `capstone.md` is still untracked locally
- [ ] A program called `prizedd` on this machine listens on many ports (4160, 4780
      among them). The browser check now asks the OS for a free port instead of
      assuming one.
- [ ] The UI check needs Chrome or Chromium on `PATH`; `init.sh` skips it with a
      message when there is none, so CI without a browser will not fail.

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

Build 6:

- [x] `npm test` -> `tests 135 / pass 135 / fail 0` (unchanged; the UI is not unit-tested)
- [x] `npm run check:ui` -> **12/12 checks passed** in headless Chrome over CDP:
      home lists events, city filter, case-insensitive search, price sort order,
      sold-out tier marked, sold-out radio disabled, quantity capped by seats left,
      checkout opens with a 10:00 countdown, declined card shows an error and
      allows retry, valid card pays, titles render as text not markup
- [x] `./init.sh` exit 0, now including the browser checks
- [x] `npm run seed` and SQLite persistence unaffected

Build 5:

- [x] `npm test` 135/135; `npm run oversell` 50 -> 1 success; restart persistence
      verified; committed on `build-5` (not yet pushed)

Build 4:

- [x] 128/128; every `api-examples.md` call curl-verified; PR #4 merged

Build 3:

- [x] 102/102; real `/health` verified; PR #3 merged

Build 2:

- [x] 41/41; PR #2 merged

Build 1:

- [x] demo + benchmark verified; PR #1 merged

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
