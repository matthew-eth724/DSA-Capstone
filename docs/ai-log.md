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
