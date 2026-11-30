import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BOOKING_STATES,
  FINAL_STATES,
  allowedFrom,
  assertKnownState,
  assertTransition,
  canTransition,
  isFinal,
  toMermaidStateDiagram,
  transitionBooking,
} from '../src/domain/bookingStateMachine.js';
import { DomainError } from '../src/domain/errors.js';

const ALLOWED = [
  ['pending', 'paid'],
  ['pending', 'cancelled'],
  ['paid', 'checked_in'],
  ['paid', 'refunded'],
  ['paid', 'cancelled'],
];

// Every ordered pair of states, so "every illegal move" is exhaustive rather
// than a hand-picked list that might quietly miss one.
const ALL_PAIRS = BOOKING_STATES.flatMap((from) => BOOKING_STATES.map((to) => [from, to]));
const isAllowed = ([from, to]) => ALLOWED.some(([f, t]) => f === from && t === to);

describe('booking state machine: allowed moves', () => {
  for (const [from, to] of ALLOWED) {
    it(`${from} can become ${to}`, () => {
      assert.equal(canTransition(from, to), true);
      assert.equal(assertTransition(from, to), to);
    });
  }
});

describe('booking state machine: illegal moves', () => {
  // Includes every self-transition (pending to pending) and every reverse move.
  for (const pair of ALL_PAIRS.filter((p) => !isAllowed(p))) {
    const [from, to] = pair;
    it(`${from} cannot become ${to}`, () => {
      assert.equal(canTransition(from, to), false);
      assert.throws(
        () => assertTransition(from, to),
        (error) => {
          assert.ok(error instanceof DomainError);
          assert.equal(error.code, 'INVALID_TRANSITION');
          assert.equal(error.details.from, from);
          assert.equal(error.details.to, to);
          return true;
        },
      );
    });
  }
});

describe('booking state machine: the brief example', () => {
  it('refuses to pay for a cancelled booking', () => {
    assert.throws(() => assertTransition('cancelled', 'paid'), (error) => {
      assert.ok(error instanceof DomainError);
      assert.equal(error.code, 'INVALID_TRANSITION');
      return true;
    });
  });
});

describe('booking state machine: final states', () => {
  it('treats cancelled, refunded and checked_in as final', () => {
    assert.deepEqual([...FINAL_STATES], ['cancelled', 'refunded', 'checked_in']);
    for (const state of FINAL_STATES) {
      assert.equal(isFinal(state), true);
      assert.deepEqual([...allowedFrom(state)], [], `${state} leads nowhere`);
    }
  });

  it('does not treat pending or paid as final', () => {
    assert.equal(isFinal('pending'), false);
    assert.equal(isFinal('paid'), false);
  });
});

describe('booking state machine: unknown states', () => {
  it('rejects an unknown state with INVALID_STATE', () => {
    assert.throws(() => assertKnownState('teleported'), (error) => {
      assert.equal(error.code, 'INVALID_STATE');
      return true;
    });
  });

  it('answers false rather than throwing inside canTransition', () => {
    assert.equal(canTransition('pending', 'teleported'), false);
    assert.equal(canTransition('nonsense', 'paid'), false);
  });
});

describe('booking state machine: applying a move', () => {
  it('mutates the booking and returns the same reference', () => {
    const booking = { status: 'pending' };
    const result = transitionBooking(booking, 'paid');
    assert.equal(result, booking);
    assert.equal(booking.status, 'paid');
  });

  it('leaves the booking untouched when the move is illegal', () => {
    const booking = { status: 'cancelled' };
    assert.throws(() => transitionBooking(booking, 'paid'));
    assert.equal(booking.status, 'cancelled', 'a refused move changes nothing');
  });
});

describe('booking state machine: diagram', () => {
  it('renders a Mermaid stateDiagram containing every allowed move', () => {
    const diagram = toMermaidStateDiagram();
    assert.match(diagram, /^stateDiagram-v2/);
    for (const [from, to] of ALLOWED) {
      assert.ok(diagram.includes(`${from} --> ${to}`), `missing ${from} --> ${to}`);
    }
  });
});
