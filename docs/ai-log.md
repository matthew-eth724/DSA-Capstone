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
- **What was wrong (or "nothing"):** It used the built-in sort in one place even though I told it not to. The tests still passed because the built-in sort works too, so I had to read the code to catch it. I made it use its own sort and added a test that fails if the built-in one comes back. Two other things: it accepted 31 February as a date and quietly turned it into 3 March, and its date filter left out events happening in the evening on the last day. I had it fix both.

## Build 3 — Architecture, state machine and server skeleton

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 4 — A working REST API (in memory)

### Prompt 1:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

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
