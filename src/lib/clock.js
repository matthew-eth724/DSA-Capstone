// A clock the code asks for the time, instead of reading the wall clock itself.
//
// Without this, a test for "an offer expires after 15 minutes" would have to
// sleep for 15 minutes, which is not a test anyone runs. With it, the test moves
// the clock and the rule is checked in a millisecond.
//
// Nothing in src/domain or src/services calls Date.now() directly. If you find a
// stray `new Date()` in a rule, that rule cannot be tested at a boundary.

export function createClock(startMs = Date.now()) {
  let current = startMs;

  return {
    now() {
      return current;
    },

    nowIso() {
      return new Date(current).toISOString();
    },

    // Test helpers. Named clearly so a real reading is never mistaken for these.
    advanceBy(ms) {
      current += ms;
      return current;
    },

    advanceMinutes(minutes) {
      return this.advanceBy(minutes * 60_000);
    },

    advanceDays(days) {
      return this.advanceBy(days * 24 * 60 * 60_000);
    },

    setTo(ms) {
      current = ms;
      return current;
    },
  };
}

// The clock the server actually uses. Still askable, still controllable in tests
// by passing a different one, but wired to real time by default.
export function createSystemClock() {
  let offset = 0;
  return {
    now: () => Date.now() + offset,
    nowIso: () => new Date(Date.now() + offset).toISOString(),
    advanceBy: (ms) => { offset += ms; return Date.now() + offset; },
    advanceMinutes: (m) => { offset += m * 60_000; return Date.now() + offset; },
    advanceDays: (d) => { offset += d * 24 * 60 * 60_000; return Date.now() + offset; },
    setTo: (ms) => { offset = ms - Date.now(); return ms; },
  };
}

export const DAY_MS = 24 * 60 * 60 * 1000;
