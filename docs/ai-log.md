# AI log

Every important prompt: what I asked, what came back, what was wrong with it, and what I
changed. One entry minimum per build.

---

## Build 1 — Domain core in the terminal

### Entry 1: Repository and harness setup

**What I asked.** Review `capstone.md`, then stand the project up: clone the course repo,
work on `build-1`, and create a harness so an agent can resume reliably across sessions.

**What came back.** An initial read of `capstone.md` (nine builds, three hard problems,
AI log requirement). A harness of five files — `AGENTS.md`, `feature_list.json`,
`progress.md`, `session-handoff.md`, `init.sh` — built from the `harness-creator` skill's
five-subsystem model, but written directly rather than using its scaffolding script.

**What was wrong with it.** Two things, one in the tooling and one I only caught by
checking:

1. The skill's `create-harness.mjs` emits an `npm install` verification step. This project
   has deliberately zero dependencies, so that step would be dead weight in the gate. I
   wrote `init.sh` myself: Node-version check → `node --check` on every `.js` → `npm test`
   if a test script exists → `npm run demo`.
2. A structural validator flagged `scope` at 4/5 because my rule read "One build at a time"
   while it looked for the literal phrase "one feature at a time". That is a phrase-matching
   artefact, but the fix costs nothing and removes ambiguity, so I wrote both.

**What I changed.** Custom `init.sh`; the rule reworded; harness scored 100/100 and
`./init.sh` exits 0.

### Entry 2: Cloning, and a trap I nearly walked into

**What I asked.** Clone the project and switch to `build-1`.

**What came back.** A clone where the default branch `main` was **not** a starter skeleton
but the completed course solution — 19 commits ahead of `build-1`, merged through build-9,
including a full React UI in `event-ui/`.

**What was wrong with it.** Nothing in the code — the risk was procedural. `capstone.md`
reads as if you start from `build-1` and build upward, so `main` having builds 2–9 already
in it is a trap: it hands over the three graded hard problems (overselling in build-5,
refunds and waitlists in build-8). The `build-1` branch is the real starting point: 11
files, domain core only, no tests until Build 2.

**What I changed.** Checked out `build-1` and recorded an explicit rule in `progress.md`
and `session-handoff.md`: **do not merge `main` into `build-1`** — treat `origin/main` as
an answer key, not a source. Verified the checkout by running the demo and benchmark
rather than trusting the file list.

### Entry 3: Verifying Build 1 against its done-when list

**What I asked.** Check whether Build 1 is actually implemented.

**What came back.** Yes, functionally. I read the four domain files against
`docs/milestones.md` and ran the demo end to end.

**What was wrong with it.** Only the process item. The code satisfies all three functional
criteria, but "your first pull request is merged" was unmet, which is why this PR exists.

What I checked, rather than accepting a green demo as proof:

- **Capacity rule** — `bookTickets` computes `seatsLeft` and throws `SOLD_OUT` *before*
  `tier.sold += quantity`. Order matters; incrementing first would let the demo pass while
  overselling in the gap.
- **Waitlist FIFO** — `waitlistQueue.js` is a real linked list with `#head`/`#tail`, so
  enqueue and dequeue are O(1). A `shift()` on an array would be O(n) and would pass the
  demo just as well.
- **Lookup by reference** — `bookingsByReference` is a `Map`, which is what makes the
  benchmark meaningful.
- **Money** — `priceCents` is a whole number; `requireWholeNumber` rejects floats.
- **Reference codes** — `referenceCode` excludes `0/O/1/I` and uses `randomBytes` with a
  32-character alphabet, so `byte % 32` is unbiased.

**Known limitation, accepted on purpose.** `offerNextOnWaitlist` only considers the head of
the queue. Chidi (wants 2) gets offered when 2 seats free up. But if the head wants 4 and
only 2 are free, the queue stalls instead of passing to the next person. The source comments
this and poses it as a class question. It is left alone here: it is the waitlist hard
problem, and Build 8 is where it gets solved.
## Build 2 — Event search, sorting, backlog, first tests

### Entry 1: Search, merge sort and the first test suite

**What I asked.** Implement Build 2 per `docs/build-2.md`: a hand-written stable
`mergeSort`, `publishEvent`/`listEventSummaries` in `inventory.js`, and
`eventSearch.js` with `filterEvents`, `sortEvents` and `searchEvents` as pure
functions. One test per acceptance criterion for S02, S03, S04, S05 and S06, plus
`npm test`.

**What came back.** Working implementations of all four deliverables and 41 passing
tests across three files.

**What was wrong with it.** Four things, three of which a green test run would not
have caught:

1. **I used `Array.prototype.sort` inside `listEventSummaries`.** In the one Build
   whose entire point is writing your own sort. It passed every test — the output
   was correctly ordered — because `sort` is a valid sort. It was only wrong
   against the brief. Replaced with `mergeSort` and added a test that swaps
   `Array.prototype.sort` for a throwing stub, so the suite now fails if anyone
   sneaks it back in.
2. **`Date.parse` silently accepts impossible dates.** `'2026-02-31'` does not
   throw; it rolls forward to 3 March. So a typo in a date filter would quietly
   filter the wrong range instead of raising `VALIDATION`. Caught by the test for
   "a date that is not a real date". Fixed by rebuilding date-only values with
   `Date.UTC` and checking the parts round-trip.
3. **A date-only `to` had to cover the whole day.** The brief says filtering up to
   `2026-12-05` includes a 5 PM event that day. Midnight-only comparison would
   exclude it. Added the end-of-day adjustment, and a test that a 6 December event
   is still excluded.
4. **Tie-breaks needed to be deterministic.** "The two events on the same day stay
   in title order" cannot be met by luck, so every comparator falls through to
   title and then id. I also avoided `localeCompare`, which would make ordering
   depend on the machine's language settings and make tests flaky.

**Checked that the tests actually bite.** A passing suite proves little on its own,
so I broke the code five ways and confirmed the suite caught each one:

| Break | Result |
|---|---|
| `<=` to `<` in the merge (unstable) | 2 failures |
| Drop the `slice()` copy (mutates input) | 1 failure |
| `to` no longer covers the whole day | 2 failures |
| Remove the title tie-break | 2 failures |
| Allow publishing an event with no tiers | 1 failure |

**Wrote S04 myself, as the brief requires.** `docs/build-2.md` leaves S04 blank on
purpose ("written by you, in pairs, during the class"). I wrote the three criteria
before writing any code, because they decide the design: publishing an event with
no tiers is `INVALID_STATE` and a bad id is `NOT_FOUND`, and unpublishing is
visibility only — existing bookings are untouched. That last point steers the data
model, so it is written into a test.

### Entry 2: Restoring `docs/build-2.md`

**What I asked.** Start Build 2.

**What came back.** `docs/build-2.md` did not exist. The Build 1 cleanup had removed
it along with the other per-build docs.

**What was wrong with it.** My own earlier tidy-up was over-broad. I removed
`docs/build-2.md` through `build-9.md` on the reasoning that they documented
milestones not yet reached, but each one is the *spec* for a future Build, not a
record of finished work. Without it there is no authoritative list of Build 2's
acceptance criteria.

**What I changed.** Restored it from the `pre-cleanup` tag. Build 3's file will need
the same treatment when that work starts.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

