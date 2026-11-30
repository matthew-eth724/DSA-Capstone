# Writing AI log entries

How every agent that works on this repo must fill in `docs/ai-log.md`.

The log is graded. It is read by a human marking **the student's judgment**, not the
code. An entry that reads like it was written by the agent is worth nothing, because
it proves nothing about whether the student checked the work.

Read this before touching `docs/ai-log.md`.

## The one rule

**You draft entries as the student, in third person. You do not praise yourself, and
you do not explain the code.**

Every "What I asked" line starts with the student, every "it" is you.

## Format

Use exactly the three lines already in the template. Do not add headings, bullet points
inside bullets, tables, or a summary at the end.

```markdown
### Prompt N:
- **What I asked:** ...
- **What came back:** ...
- **What was wrong (or "nothing"):** ...
```

One entry per significant prompt. If a single prompt produced a fix and then a second
fix, that is still one entry — put both under "What was wrong".

## Voice

| Write this | Not this |
|---|---|
| I asked the agent to ... | The implementation was refactored to ... |
| It used the built-in sort | `Array.prototype.sort` was invoked in `listEventSummaries` |
| I had it fix both | The issues were subsequently remediated |
| The tests still passed, so I had to read the code | Comprehensive test coverage validated the change |
| It accepted 31 February as a date | `Date.parse` rollover behaviour caused silent coercion |

Rules:

- **First person for the student, "it" for you.** "I asked the agent to", "it wrote",
  "I had it fix".
- **Short sentences.** If a sentence has two commas and "which", split it.
- **Plain words.** "built-in sort", not `Array.prototype.sort`. "date filter", not
  "date-only bound with end-of-day inclusivity".
- **Name the code file only when it matters** to understanding the mistake.
- **No jargon the student would not use out loud.** No "refactor", "robust",
  "leverage", "comprehensive", "idempotent" unless the course taught the word and the
  student would write it.
- **No praise.** Never write "the agent did well" or "this was a good solution".

## What goes in "What was wrong"

The single most valuable thing to write is: **a mistake that testing did not catch.**

Highest value, in order:

1. The agent broke a rule you gave it, and the tests still went green.
2. The agent's answer was technically right but did the wrong thing for the product.
3. The agent silently did something surprising (rolled a date forward, ignored a flag).
4. A test the agent wrote was wrong or asserted nothing.
5. "Nothing" — allowed, and honest, if you genuinely checked and found nothing.

Unacceptable:

- Restating what the code does. That is not a mistake.
- "Nothing was wrong" when you only ran `npm test` and did not read the code.
- Admitting a mistake you did not actually fix.

## Things that never go in the log

- **The reference solution.** If you can read `docs/build-N.md` (the prompt) that is
  fine. If you are looking at another branch, a merged PR, or a `pre-cleanup`-style tag
  to write the entry, stop — that is copying the answer into a graded file.
- **A list of everything you did.** The log is about mistakes, not a changelog.
- **Claims you did not verify.** If the entries say "I had it fix it and the test
  proves it", that test must exist and must fail without the fix.
- **Secrets, tokens, or personal data.**

## Worked example

Real entry from this repo, Build 2. Copy the shape, not the content:

```markdown
### Prompt 1:
- **What I asked:** I asked the agent to write the merge sort itself instead of using
  the built-in sort, and to add publish, list, search and filter. I also asked for
  tests for S02, S03, S04, S05 and S06.
- **What came back:** It wrote the sort, the search functions, the publish and list
  functions, and 41 tests. All of them passed.
- **What was wrong (or "nothing"):** It used the built-in sort in one place even though
  I told it not to. The tests still passed because the built-in sort works too, so I had
  to read the code to catch it. I made it use its own sort and added a test that fails if
  the built-in one comes back. Two other things: it accepted 31 February as a date and
  quietly turned it into 3 March, and its date filter left out events happening in the
  evening on the last day. I had it fix both.
```

Why it works: it names a rule that was broken, admits the tests did not catch it, says
what the student did about it, and uses no words a student would not say.

## Before you commit

- [ ] One entry per build, minimum, and it is not empty
- [ ] Third person, "I asked" / "it"
- [ ] No jargon the student would not use out loud
- [ ] The "what was wrong" names a real mistake, or says "nothing" honestly
- [ ] Any claimed fix is backed by a test that exists
- [ ] You did not copy anything from `main`'s or a tag's later-build content

## Do not

- Do not write the log for builds the student has not worked on. Leave the template empty.
- Do not write entries for builds already marked done in `feature_list.json` unless
  asked — those are the student's record of their own session.
- Do not treat the log as optional. `AGENTS.md` and the course's definition of done both
  make it a hard requirement.
