# AGENTS.md

Project harness for the *Event Ticketing and Booking* capstone: an agent-assisted,
nine-build full-stack ticketing platform. See `capstone.md` for the assignment brief.

This file is routing and invariants only. Project facts live in `capstone.md`,
`docs/milestones.md`, and `docs/user-stories.md`.

## Startup Workflow

Before writing code:

1. **Confirm working directory** with `pwd` (must contain `capstone.md` and `package.json`)
2. **Read this file** completely
3. **Read `progress.md`** and `feature_list.json` — find the single active build
4. **Read the active build's entry** in `docs/milestones.md` (done-when list)
5. **Confirm the branch**: `git rev-parse --abbrev-ref HEAD` must be `build-N` for the active build
6. **Run `./init.sh`** to verify the environment is healthy

If baseline verification is failing, repair that before adding new scope.

## Working Rules

- **One feature at a time**: exactly one build (one feature) in `feature_list.json` may be
  `in-progress` — one build at a time, no exceptions
- **Branch per build**: work on `build-N`, open a PR into `main`, never push straight to `main`
- **Never push without explicit approval**: the operator says when. Commit locally and stop;
  do not `git push`, do not open a PR, do not merge until told to. Applies to every branch.
- **Verification required**: never claim done without running the checks in `./init.sh`
- **Money is integer minor units** (kobo/cents). No floats, no decimals, anywhere.
- **Domain layer is pure**: `src/domain/` does no I/O, no HTTP, no DB, no clock reads
- **No outside packages**: Node stdlib + SQLite only. Adding a dependency is a scope violation.
- **Never commit secrets**: no passwords, tokens, API keys, or `.env` files
- **AI log required**: every build adds at least one entry to `docs/ai-log.md`
- **AI log entries follow `docs/ai-log-guide.md`**: draft them in third person as the
  student ("I asked the agent to", "it used"), plain words, naming real mistakes. Never
  copy from `main` or a tag's later-build content.
- **Stay in scope**: do not touch files unrelated to the active build
- **You own every line**, including lines an AI wrote

## Verification Commands

Full verification (recommended):

```bash
./init.sh
```

Required checks:

- `npm run test` — Node's built-in test runner
- `node --check <file>` — static syntax check on changed files
- `npm run demo` (Build 1+) / `npm run benchmark` (Build 1+) where relevant
- Overselling proof (Build 5+): concurrent-buy test must show exactly one winner

Record the command and its output as evidence. "It compiles" is not evidence.

## Definition of Done

A feature is done only when ALL of the following are true:

- [ ] The build's "Done when" items in `docs/milestones.md` are all satisfied
- [ ] Verification actually ran and its output is quoted in `feature_list.json` evidence
- [ ] New or changed behavior has a test that fails without the change
- [ ] `docs/ai-log.md` has an entry for the prompt that produced this work
- [ ] Work is committed on `build-N` and a PR into `main` exists
- [ ] `progress.md` and `feature_list.json` are updated
- [ ] Repo remains restartable — `./init.sh` passes from a clean state

## Scope Boundaries

- Do not start build N+1 work while build N is unfinished
- Do not add frameworks, bundlers, ORMs, or auth libraries
- Do not restructure `src/domain/` rules to make a UI or API concern easier
- The three hard problems (overselling, refunds, waitlists) are graded — do not stub them
- If a request implies skipping a hard problem, stop and flag it

## Escalation

- **Architecture decisions**: consult `docs/milestones.md`; if still ambiguous, ask the user
- **Unclear requirements**: check `docs/user-stories.md`; if still ambiguous, ask the user
- **Repeated test failures**: update `progress.md`, flag for human review — do not paper over
- **Concurrency/flakiness**: never fix a race by adding a sleep or retry

## End of Session

1. Update `progress.md` with current state, what is done, and the next action
2. Update `feature_list.json` status and evidence
3. Append the AI-log entry if not already written — follow `docs/ai-log-guide.md`
4. Record unresolved risks in `session-handoff.md`
5. Commit on `build-N` once work is in a safe state

## Required Artifacts

- `feature_list.json` — build state tracker (source of truth for what is active)
- `progress.md` — session continuity log
- `session-handoff.md` — multi-session handoff
- `init.sh` — standard startup and verification path
- `docs/ai-log.md` — graded record of prompts and corrections
- `docs/ai-log-guide.md` — how to write those entries; read before editing the log
