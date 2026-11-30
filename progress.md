# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-3 — Architecture, state machine and server skeleton
**Branch:** `build-3` (from `main` @ `8759f7d`)

## Status

### What's Done

- [x] Build 2 merged to `main` (PR #2)
- [x] `docs/build-3.md` restored from the `pre-cleanup` tag
- [x] `docs/architecture.md` — layers, data model, booking life cycle (3 Mermaid diagrams)
- [x] `src/domain/bookingStateMachine.js` — 5 states, allowed moves as data,
      `canTransition`, `assertTransition`, and a generated Mermaid diagram
- [x] `src/http/router.js` — method + path with `:params`, 405 vs 404 distinction
- [x] `src/http/app.js` — `/health`, JSON 404/400, one error shape, static serving
      with containment, no stack traces, single code-to-status map
- [x] `src/config.js`, `src/server.js`, `npm start`
- [x] 102 tests across state machine, router, HTTP app and config
- [x] AI-log entry for Build 3

### What's In Progress

- [ ] Opening the `build-3` PR and merging it

### What's Next

1. Commit, push `build-3`, open PR into `main`, merge
2. Build 4: restore `docs/build-4.md`, then the in-memory REST API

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

Build 3:

- [x] `npm test` -> `tests 102 / pass 102 / fail 0`
- [x] `./init.sh` exit 0
- [x] Real server: `PORT=4125 npm start` then `curl /health` -> `{"status":"ok"}`
- [x] `curl /` -> 200 text/html; `curl /api/nope` -> `{"error":{"code":"NOT_FOUND",...}}`
- [x] `npm run demo` unaffected (no regression)
- [x] Mutation checks, after closing three gaps the first pass missed:
      dropped containment check (caught), plain `startsWith` (now caught),
      stack-trace leak (now caught), `cancelled -> paid` allowed (caught),
      NUL-byte check removed (now caught)

Build 2:

- [x] `npm test` 41/41; `./init.sh` exit 0; 5 mutation checks caught; PR #2 merged

Build 1:

- [x] `npm run demo` + benchmark verified; PR #1 merged

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
