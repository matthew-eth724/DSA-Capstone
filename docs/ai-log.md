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

### Prompt 1: reproduce the problem
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2: fix it
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 6 — Frontend on mock data

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 7 — Login, roles and a connected app

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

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
