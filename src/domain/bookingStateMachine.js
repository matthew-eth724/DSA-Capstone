// The booking life cycle, as data rather than as scattered if-statements.
//
// Every state and every allowed move lives in ALLOWED_TRANSITIONS. Route
// handlers and services ask this module instead of each writing their own
// check, so there is exactly one answer to "is this move legal?".
//
//      pending ──pay──> paid ──check in──> checked_in  (final)
//         │               │
//    cancel│          refund│
//         v               v
//    cancelled (final)  refunded (final)
//
// cancelled, refunded and checked_in are final: nothing leaves them.

import { DomainError } from './errors.js';

export const BOOKING_STATES = Object.freeze([
  'pending',
  'paid',
  'cancelled',
  'refunded',
  'checked_in',
]);

export const FINAL_STATES = Object.freeze(['cancelled', 'refunded', 'checked_in']);

const ALLOWED_TRANSITIONS = Object.freeze({
  // A person can pay for a held booking, or give up the seats.
  pending: Object.freeze(['paid', 'cancelled']),
  // A paid booking can be used at the door, refunded, or cancelled (which in
  // Build 8 means cancel-then-refund; the refund policy decides the amount).
  paid: Object.freeze(['checked_in', 'refunded', 'cancelled']),
  // Final. A cancelled booking cannot be paid for, which is the example the
  // brief calls out.
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
  checked_in: Object.freeze([]),
});

function isKnownState(state) {
  return Object.hasOwn(ALLOWED_TRANSITIONS, state);
}

export function assertKnownState(state) {
  if (!isKnownState(state)) {
    // An unknown state is a programming error, not a customer's mistake, so it
    // gets its own code rather than being lumped in with a bad transition.
    throw new DomainError('INVALID_STATE', `Unknown booking state: ${state}`);
  }
  return state;
}

export function isFinal(state) {
  assertKnownState(state);
  return FINAL_STATES.includes(state);
}

export function allowedFrom(state) {
  assertKnownState(state);
  return ALLOWED_TRANSITIONS[state];
}

export function canTransition(from, to) {
  // Deliberately total: canTransition answers false for nonsense input instead
  // of throwing, so callers can use it in a condition.
  if (!isKnownState(from) || !isKnownState(to)) return false;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    // Say why it failed, because "cannot go from cancelled to paid" is what a
    // support person needs to read, not "illegal transition".
    const reason = isFinal(from)
      ? `${from} is final`
      : `${from} can only become ${ALLOWED_TRANSITIONS[from].join(' or ') || 'nothing'}`;
    throw new DomainError('INVALID_TRANSITION', `Cannot move a booking from ${from} to ${to}: ${reason}`, {
      from,
      to,
    });
  }
  return to;
}

// Applies a move to a booking object and returns the same object, so callers
// keep one reference. Kept here so no service invents its own rule.
export function transitionBooking(booking, to) {
  assertTransition(booking.status, to);
  booking.status = to;
  return booking;
}

// Mermaid source for docs/architecture.md. Generated from the same data the
// code uses, so the diagram cannot drift away from the implementation.
export function toMermaidStateDiagram() {
  const lines = ['stateDiagram-v2', '    [*] --> pending'];
  for (const state of BOOKING_STATES) {
    for (const next of ALLOWED_TRANSITIONS[state]) {
      lines.push(`    ${state} --> ${next}`);
    }
  }
  for (const state of FINAL_STATES) {
    lines.push(`    ${state} --> [*]`);
  }
  return lines.join('\n');
}
