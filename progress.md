# Session Progress Log

## Current State

**Last Updated:** 2026-02-14
**Active Feature:** build-5 — SQLite and the overselling fix
**Branch:** `build-5` (from `main` @ `5973b0d`)

## Status

### What's Done

- [x] Build 8 committed on `build-8` (pending push)
- [x] `docs/build-9.md` restored from the `pre-cleanup` tag
- [x] `src/lib/ticketToken.js` — signed ticket codes, own secret, constant-time
      compare, payload is a reference and a time only
- [x] `src/services/checkinService.js` — forged, wrong event, cancelled, duplicate,
      and a single conditional UPDATE so two scanners admit exactly one
- [x] `src/http/checkinRoutes.js` — staff only; `POST /api/checkin`
- [x] `src/http/securityHeaders.js` — CSP without unsafe-inline/eval, nosniff,
      referrer, frame and permissions policies; applied to every response
- [x] `src/lib/rateLimit.js` — fixed-window limiter; login 20/15min, check-in 120/min
- [x] `public/js/qr.js` — wrapper over the vendored encoder
- [x] `public/js/qrcode-generator.mjs` — vendored, MIT, copyright intact
- [x] QR on every paid ticket in `tickets.html`; `public/checkin.html`
- [x] `.github/workflows/ci.yml` — Node 22, `npm test`, syntax gate
- [x] `docs/security-checklist.md`, `.env.example`
- [x] `test/build9.test.js` — 23 tests; `scripts/browser-check-build9.js` — 13 checks
- [x] AI-log entry for Build 9

### What's In Progress

- [ ] Commit Build 9 on `build-9` — waiting for approval
- [ ] Push — waiting for approval

### What's Next

1. Review, say commit
2. Push `build-9`; open PRs for builds 5-9 when the operator says so
3. The debugging exercise still needs `docs/debugging-exercise.md` from the instructor

## Blockers / Risks

- [ ] **Builds 8 and 9 are local only.** Only `build-7` has been pushed. `main` is
      still at `5973b0d`.
- [ ] `docs/debugging-exercise.md` is instructor-supplied and missing, so the
      Build 8 "debugging exercise write-up" done-when item is outstanding
- [ ] **CI has not actually run on GitHub yet.** The workflow is written and the
      suite passes on Node 22 locally, but a green check needs a push.
- [ ] The vendored `public/js/qrcode-generator.mjs` is 2237 lines of third-party code
      kept in the repo rather than installed. Update it by replacing the file.
- [ ] `TICKET_SECRET` unset in development means a temporary secret, so QR codes
      issued before a restart stop working. The server warns.
- [ ] Rate-limit counters are in memory, per process. Behind a load balancer the
      effective limit multiplies by the number of instances.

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

Build 9:

- [x] `npm test` -> `tests 214 / pass 214 / fail 0`, on **Node 24.22.1 and
      Node 22.23.5** (the version CI uses)
- [x] `npm run check:build9` -> **13/13** in headless Chrome: organizer publishes;
      attendee books, pays and sees a 150x150 QR whose code contains no email;
      staff scan admits; second scan refused as a duplicate with the first-use time;
      forged and made-up codes refused; an attendee is not offered the form;
      CSP, nosniff, referrer and frame headers are served
- [x] `npm run check:ui` 14/14, `check:auth` 17/17, `check:build8` 15/15
- [x] `./init.sh` exit 0
- [x] QR codes verified with an **independent decoder** (OpenCV): 5/5 decode correctly
- [x] Mutation checks, 6 breaks, all caught: ticket signature skipped, check-in not
      conditional on status, cancelled bookings allowed, event id ignored, rate
      limiter always allows, CSP allowing inline scripts
- [x] CI workflow simulated locally: `node --version`, `npm test`, `node --check`
      across src/scripts/test all pass on Node 22

## Not done

- [ ] The CI workflow has not run on GitHub. A green check needs a push.
- [ ] The debugging exercise write-up: `docs/debugging-exercise.md` is
      instructor-supplied and not in the repo.

## Notes for Next Session

Checkout is clean on `build-1`. The demo and benchmark already run, so Build 1's skeleton
is present upstream — the work is confirming the rules against `docs/milestones.md`,
finding what is wrong or missing, and writing the first `docs/ai-log.md` entry.
