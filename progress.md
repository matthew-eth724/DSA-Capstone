# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-1 — Domain core in the terminal
**Branch:** `build-1` (clean, tracking `origin/build-1`)

## Status

### What's Done

- [x] Harness created: `AGENTS.md`, `feature_list.json`, `progress.md`, `session-handoff.md`, `init.sh`
- [x] Build map extracted from `capstone.md` into `feature_list.json`
- [x] Upstream repo cloned; `docs/milestones.md` and `docs/user-stories.md` now present
- [x] Checked out `build-1`, tracking `origin/build-1`
- [x] `npm run demo` verified (Ada books 2, Bayo SOLD_OUT, sell-out, waitlist, lookup by ref, cancel releases seats)
- [x] `npm run benchmark` verified (Map ~1,879x faster than Array.find at 100k)
- [x] `./init.sh` passes end to end

### What's In Progress

- [ ] Nothing yet — ready to start Build 1 review work

### What's Next

1. Read `docs/milestones.md` Build 1 "Done when" list
2. Read the four domain files per the brief's reading order
3. Confirm each Build 1 done-when item against the code, fix what is wrong
4. Add the first `docs/ai-log.md` entry
5. Commit on `build-1`, open PR into `main`

## Blockers / Risks

- [x] RESOLVED: `docs/milestones.md` + `docs/user-stories.md` existed upstream; cloned in
- [x] RESOLVED: `package.json` exists on `build-1` with `demo` and `benchmark`
- [ ] `main` is the **completed course solution** (19 commits ahead of `build-1`, merged
      through build-9). `build-1` is the correct starting point. Do not merge `main` into
      `build-1` — that would hand over every later milestone's answer.
- [ ] No `test` script on `build-1`. Expected: automated tests arrive in Build 2, so
      `./init.sh` skips that step with a clear message rather than failing.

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

- [x] `./init.sh` exits 0 on `build-1`: Node 24.22.1 gate, syntax check, test step skipped
      (no `test` script until Build 2), demo ran, verification complete
- [x] `npm run demo` shows the full expected sequence from the brief
- [x] `npm run benchmark`: Map 0.35 ms vs Array.find 655.77 ms for 500 of 100,000
- [x] `node .../validate-harness.mjs --target .` → 100/100
- [ ] Build 1 done-when items in `docs/milestones.md` — not yet reviewed

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
