import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createStore,
  createEvent,
  addTier,
  publishEvent,
  unpublishEvent,
  listEventSummaries,
  bookTickets,
  seatsLeft,
  findBookingByReference,
  MAX_TICKETS_PER_BOOKING,
} from '../src/domain/inventory.js';
import { DomainError } from '../src/domain/errors.js';

const STARTS_AT = '2026-12-05T17:00:00Z';

function codesMatch(fn, code) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof DomainError, 'throws a DomainError');
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected ${code} to be thrown`);
}

function draftEvent(store, overrides = {}) {
  return createEvent(store, {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: STARTS_AT,
    organizerId: 'organizer-1',
    ...overrides,
  });
}

describe('S02: create an event', () => {
  // Given an organizer
  // When they create an event with a title, city, venue and a valid date
  // Then the event is saved as a draft with a new id, and it is not on the public list.
  it('saves a draft with a new id, hidden from the public list', () => {
    const store = createStore();
    const event = draftEvent(store);

    assert.ok(event.id);
    assert.equal(event.status, 'draft');
    assert.equal(store.events.get(event.id), event);
    assert.deepEqual(listEventSummaries(store), []);
  });

  // Given a missing title or city, or a date that is not a real date
  // When the organizer creates the event
  // Then the request is rejected with VALIDATION and nothing is saved.
  it('rejects a missing title, missing city, and a bad date, saving nothing', () => {
    const store = createStore();

    codesMatch(() => draftEvent(store, { title: '' }), 'VALIDATION');
    codesMatch(() => draftEvent(store, { title: '   ' }), 'VALIDATION');
    codesMatch(() => draftEvent(store, { city: '' }), 'VALIDATION');
    codesMatch(() => draftEvent(store, { startsAt: 'not-a-date' }), 'VALIDATION');

    assert.equal(store.events.size, 0);
  });
});

describe('S03: add ticket tiers', () => {
  // Given a draft event
  // When the organizer adds a tier "General" at 500000 kobo with capacity 100
  // Then the tier is saved with 0 sold and 100 seats left.
  it('saves a tier with nothing sold and the full capacity left', () => {
    const store = createStore();
    const event = draftEvent(store);
    const tier = addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 100 });

    assert.equal(tier.sold, 0);
    assert.equal(seatsLeft(tier), 100);
    assert.equal(tier.priceCents, 500_000);
    assert.deepEqual(event.tierIds, [tier.id]);
  });

  // Given any event
  // When the price is not a whole number, or the capacity is less than 1
  // Then the request is rejected with VALIDATION.
  it('rejects a fractional price and a capacity below 1', () => {
    const store = createStore();
    const event = draftEvent(store);

    codesMatch(() => addTier(store, event.id, { name: 'G', priceCents: 5000.5, capacity: 10 }), 'VALIDATION');
    codesMatch(() => addTier(store, event.id, { name: 'G', priceCents: 5000, capacity: 0 }), 'VALIDATION');
    codesMatch(() => addTier(store, event.id, { name: 'G', priceCents: 5000, capacity: 1.5 }), 'VALIDATION');
    assert.equal(event.tierIds.length, 0);
  });

  // Given an event id that does not exist
  // When the organizer adds a tier
  // Then the request is rejected with NOT_FOUND.
  it('rejects an unknown event id', () => {
    const store = createStore();
    codesMatch(() => addTier(store, 'no-such-event', { name: 'G', priceCents: 100, capacity: 1 }), 'NOT_FOUND');
  });
});

describe('S04: publish and unpublish', () => {
  // Given a draft event with at least one ticket tier
  // When the organizer publishes it
  // Then its status becomes published and it appears on the public list.
  it('publishes an event that has tiers, making it public', () => {
    const store = createStore();
    const event = draftEvent(store);
    addTier(store, event.id, { name: 'General', priceCents: 100_000, capacity: 5 });

    publishEvent(store, event.id);

    assert.equal(event.status, 'published');
    assert.deepEqual(listEventSummaries(store).map((e) => e.id), [event.id]);
  });

  // Given an event that is already published
  // When the organizer unpublishes it
  // Then its status becomes draft, hidden from the public list again.
  //      Unpublishing is not a cancel: existing bookings are untouched.
  it('unpublishes to draft and hides it without touching bookings', () => {
    const store = createStore();
    const event = draftEvent(store);
    const tier = addTier(store, event.id, { name: 'General', priceCents: 100_000, capacity: 5 });
    publishEvent(store, event.id);
    const booking = bookTickets(store, tier.id, 'ada', 2);

    unpublishEvent(store, event.id);

    assert.equal(event.status, 'draft');
    assert.deepEqual(listEventSummaries(store), []);
    assert.equal(booking.status, 'pending', 'an existing booking still stands');
    assert.equal(seatsLeft(tier), 3);
  });

  // Given an event with no ticket tiers, or an event id that does not exist
  // When the organizer publishes it
  // Then the request is rejected with INVALID_STATE (no tiers) or NOT_FOUND (bad id).
  it('refuses to publish an event with no tiers', () => {
    const store = createStore();
    const event = draftEvent(store);
    codesMatch(() => publishEvent(store, event.id), 'INVALID_STATE');
    assert.equal(event.status, 'draft');
  });

  it('refuses to publish an unknown event id', () => {
    const store = createStore();
    codesMatch(() => publishEvent(store, 'no-such-event'), 'NOT_FOUND');
  });
});

describe('S06: book tickets', () => {
  // Given a published event with 3 seats left in General
  // When an attendee books 2
  // Then a pending booking is created for 2 seats, priced in whole cents, and
  //      1 seat is left.
  it('creates a pending booking and decrements seats', () => {
    const store = createStore();
    const event = draftEvent(store);
    const tier = addTier(store, event.id, { name: 'General', priceCents: 250_000, capacity: 3 });
    publishEvent(store, event.id);

    const booking = bookTickets(store, tier.id, 'ada', 2);

    assert.equal(booking.status, 'pending');
    assert.equal(booking.quantity, 2);
    assert.equal(booking.amountCents, 500_000);
    assert.ok(Number.isInteger(booking.amountCents), 'money is whole cents');
    assert.equal(seatsLeft(tier), 1);
    assert.equal(findBookingByReference(store, booking.reference), booking);
  });

  // Given 1 seat left
  // When an attendee books 2
  // Then the booking is rejected with SOLD_OUT and nothing changes.
  it('rejects SOLD_OUT and changes nothing when too few seats remain', () => {
    const store = createStore();
    const event = draftEvent(store);
    const tier = addTier(store, event.id, { name: 'General', priceCents: 100_000, capacity: 3 });
    bookTickets(store, tier.id, 'ada', 2);

    codesMatch(() => bookTickets(store, tier.id, 'bayo', 2), 'SOLD_OUT');

    assert.equal(seatsLeft(tier), 1, 'seats were not consumed by the failure');
    assert.equal(store.bookings.size, 1, 'no booking was created');
  });

  // Given any tier
  // When the quantity is 0, negative, fractional or more than 10
  // Then the request is rejected with VALIDATION.
  it('rejects an invalid quantity', () => {
    const store = createStore();
    const event = draftEvent(store);
    const tier = addTier(store, event.id, { name: 'General', priceCents: 100_000, capacity: 100 });

    for (const quantity of [0, -1, 1.5, MAX_TICKETS_PER_BOOKING + 1]) {
      codesMatch(() => bookTickets(store, tier.id, 'ada', quantity), 'VALIDATION');
    }
    assert.equal(seatsLeft(tier), 100);
  });
});
