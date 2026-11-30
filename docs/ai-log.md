# AI log

Every important prompt: what I asked, what came back, what was wrong with it, and what I
changed. One entry minimum per build.

## Build 1 — Domain core in the terminal

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 2 — Event search, sorting, backlog, first tests

### Prompt 1:
- **What I asked:** I asked the agent to write the merge sort itself instead of using the built-in sort, and to add publish, list, search and filter. I also asked for tests for S02, S03, S04, S05 and S06.
- **What came back:** It wrote the sort, the search functions, the publish and list functions, and 41 tests. All of them passed.
- **What was wrong (or "nothing"):** It used the built-in sort in one place even though I told it not to. The tests still passed because that sort works too, so I had to read the code to catch it. I had it use its own sort and added a test that fails if the built-in one comes back. It also accepted 31 February and turned it into 3 March, and its date filter left out evening events on the last day.

## Build 3 — Architecture, state machine and server skeleton

### Prompt 1:
- **What I asked:** I asked the agent to write the architecture diagrams, the booking state machine, a small router and a web server built on node's own http module. I asked for `/health`, a JSON 404, a JSON 400 on bad JSON, one error shape everywhere, static files that cannot escape their folder, a start script and tests.
- **What came back:** All of it. Three Mermaid diagrams, the five booking states with their allowed moves, the router, the server, and 99 passing tests.
- **What was wrong (or "nothing"):** Three of the tests were not testing what they claimed. I broke the code five times to check: two breaks were caught, three were not. It could have leaked a stack trace to the browser, let a folder next to `public` be read, and there was no test for the file path check at all. I had the path check pulled into its own function and added the missing tests. All five breaks were caught after that.

## Build 4 — A working REST API (in memory)

### Prompt 1:
- **What I asked:** I asked the agent to build the in-memory API: a repository the services receive rather than import, event and booking services holding all the rules, a fake card gateway, the routes, a curl example for every call, and tests that start the real server. I told it not to add locks or transactions yet.
- **What came back:** All of it. The repository, two services, the fake gateway, ten routes, `docs/api-examples.md`, and 128 tests. Every call in the examples file works with curl.
- **What was wrong (or "nothing"):** It copied the input-checking helpers into a new file instead of moving them, so the same rules existed twice. I had it delete the originals. The tests caught all five of my deliberate breaks, which looked good. Then I fired 20 bookings at 1 seat: through the API only 1 got through, but calling the service directly, all 20 did. The bug is real and the API was hiding it. I did not fix it — that is Build 5.

## Build 5 — SQLite and the overselling fix

### Prompt 1: move to SQLite and reproduce the problem
- **What I asked:** I asked the agent to put the data in SQLite using the database that comes with Node, with the same repository methods so the services do not change, to add a seed script, and to write a demo that fires 50 bookings at 1 seat at the same moment. I told it not to fix anything yet.
- **What came back:** The tables with their constraints, a working repository, a seed script and the demo. The demo showed 50 successes for 1 seat and 50 booking rows.
- **What was wrong (or "nothing"):** The agent had to be corrected on three things to get the data in at all. It put the trick that creates a missing user row in the wrong object, so every booking failed. It also forgot that the database ignores foreign keys unless you switch them on for each connection, and it returned raw database rows to the services, which expect normal camelCase objects. More importantly, the seat-count check did nothing: `sold` read 1 in both the broken and the fixed run, while 50 bookings existed. A check that `sold` stays within capacity cannot see this, because the problem is the number of booking rows, not the counter. The demo now counts bookings for that reason.

### Prompt 2: fix it
- **What I asked:** Fix it in the database, not in JavaScript: reserve the seat with one statement that checks and writes together, use the number of changed rows to know who won, do not use a lock or a second check, and add a test that fails if the fix is removed.
- **What came back:** A single `UPDATE ... WHERE sold + ? <= capacity` whose changed-row count decides the winner. Before the fix: 50 successes. After: 1 success and 49 `SOLD_OUT`.
- **What was wrong (or "nothing"):** Two things I had to finish myself. The in-memory repository had no way to reserve a seat, so the fixed path silently failed there and seven older API tests broke; I gave it the same one-step method. And the demo alone would have been a weak proof, so the test runs the same 50 buyers down both paths in the same suite: one wins with the fix, many win without it. I checked the test bites by removing the capacity check from the `UPDATE` and by forcing the services onto the old path — both made tests fail.

**Why a lock variable or a second check does not work.** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server or a script writing to the same file never sees it, and a forgotten unlock after an error blocks every later booking.

**Known gap for Build 8.** Two cancel requests at the same moment could both pass the status check, and a refund must release seats exactly once.

## Build 6 — Frontend on mock data

### Prompt 1:
- **What I asked:** I asked the agent to build the website on fake data: a browse page with search, city and price filters and a sort menu, an event page with a quantity picker and checkout, a helper that builds page elements without ever inserting data as HTML, one file for prices, and one file the pages get data from so they never call the server directly.
- **What came back:** Both pages, the styles, the fake data and the data file, and a browser check script. All 12 browser checks passed.
- **What was wrong (or "nothing"):** The agent said the checkout worked. It did not: the box that holds the countdown was created and filled in every time, but it was never put inside the checkout, so the countdown existed in memory and nowhere on the page. Reading the code would not have shown it, and every unit test still passed because no unit test looks at a page. I only found it because the browser check asked the page for the countdown and got nothing back. I had the checkout assembled in one place. Two smaller things: the first browser script could not attach to Chrome at all, and it killed my Chrome window instead of only its own — it now uses a separate profile and only stops the browser it started. It also kept using a fixed port that another program on this machine already had, so it now asks the system for a free one.

## Build 7 — Login, roles and a connected app

### Prompt 1:
- **What I asked:** I asked the agent to add signup and login with hashed passwords and signed tokens, three roles, guards that check who owns a booking or an event, swap the fake data file for one that talks to the real server, add login, my tickets and organizer pages, and write tests for signup, login, a bad token, an expired token, a wrong role and one attendee reading another's booking.
- **What came back:** All of it, and 160 tests plus 17 browser checks that walk the whole story: an organizer signs up, publishes an event, an attendee signs up, books and pays.
- **What was wrong (or "nothing"):** Four things, and the second is the one worth remembering. First, logging in failed for everyone: the agent passed the stored user straight into the password check, but the function expects a salt and a hash under different names, so it compared against nothing and said "incorrect password" every time. Every test still passed, because the test for "wrong password and unknown email look the same" was happy that both failed. Second, two errors had no status code, so a missing token and a too-short password came back as server errors instead of 401 and 400; I found the missing token one when a test expected 401 and got 500. Third, I checked the code by breaking it on purpose seven ways, and one break survived: trusting the `alg` field in the token header. My test for that sent an empty signature, which failed for a different reason, so it never tested the check. Only when I called the token verifier directly, with a correctly signed token whose header says "no signature needed", did the test catch it. Fourth, the pages stopped working once they used the real server: the browse page showed nothing because the database was empty, and the sold-out and one-seat tiers the checks relied on only existed in the old fake data, so I put them into the seed script.

**Known gap for Build 8.** An unpaid booking never actually expires; the countdown on the checkout screen is a timer in the page, not a promise from the server. The page says so rather than pretending.

## Build 8 — Refunds, waitlist, expiry, real test suite

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 9 — QR check-in, CI, security, demo-ready

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**
