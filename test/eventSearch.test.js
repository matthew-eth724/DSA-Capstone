import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  searchEvents,
  filterEvents,
  sortEvents,
} from '../src/domain/eventSearch.js';
import { DomainError } from '../src/domain/errors.js';

// A summary is what listEventSummaries produces. Building them by hand keeps
// these tests focused on search and free of the store.
function summary(overrides = {}) {
  return {
    id: 'event-1',
    organizerId: 'organizer-1',
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: '2026-12-05T17:00:00.000Z',
    status: 'published',
    tierCount: 1,
    cheapestPriceCents: 500_000,
    seatsLeft: 10,
    tiers: [],
    ...overrides,
  };
}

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

describe('S05: search by text', () => {
  // Given events titled "Lagos Tech Meetup" and "Abuja Jazz Night"
  // When the attendee searches for "JAZZ"
  // Then only Abuja Jazz Night is returned.
  it('matches title regardless of case', () => {
    const events = [
      summary({ id: 'a', title: 'Lagos Tech Meetup' }),
      summary({ id: 'b', title: 'Abuja Jazz Night', city: 'Abuja' }),
    ];
    const result = searchEvents(events, { q: 'JAZZ' });
    assert.deepEqual(result.map((e) => e.title), ['Abuja Jazz Night']);
  });

  it('matches venue as well as title', () => {
    const result = searchEvents([summary({ venue: 'Yaba Hub' })], { q: 'yaba' });
    assert.equal(result.length, 1);
  });
});

describe('S05: filter by city', () => {
  // Given events in Lagos and Abuja
  // When the attendee filters by city "lagos"
  // Then only the Lagos events are returned, whatever the capital letters.
  it('matches city ignoring case', () => {
    const events = [
      summary({ id: 'a', city: 'Lagos' }),
      summary({ id: 'b', city: 'Abuja' }),
      summary({ id: 'c', city: 'LAGOS' }),
    ];
    const result = filterEvents(events, { city: 'lagos' });
    assert.deepEqual(result.map((e) => e.id), ['a', 'c']);
  });
});

describe('S05: filter by max price and sort by price', () => {
  // Given events with different prices
  // When the attendee sets a maximum price and sorts by price
  // Then only events whose cheapest tier is within the maximum are returned,
  //      cheapest first, and events with no tiers are left out.
  it('keeps only events within the maximum, cheapest first, dropping tierless events', () => {
    const events = [
      summary({ id: 'pricey', cheapestPriceCents: 900_000 }),
      summary({ id: 'cheap', cheapestPriceCents: 100_000 }),
      summary({ id: 'free', cheapestPriceCents: 0 }),
      summary({ id: 'no-tiers', cheapestPriceCents: null, tierCount: 0 }),
    ];
    const result = searchEvents(events, { maxPriceCents: 500_000 }, 'price');
    assert.deepEqual(result.map((e) => e.id), ['free', 'cheap']);
  });

  it('includes an event priced exactly at the maximum', () => {
    const result = filterEvents([summary({ cheapestPriceCents: 500_000 })], { maxPriceCents: 500_000 });
    assert.equal(result.length, 1);
  });

  it('puts events with no price last when sorting by price without a cap', () => {
    const events = [
      summary({ id: 'no-tiers', cheapestPriceCents: null, tierCount: 0 }),
      summary({ id: 'paid', cheapestPriceCents: 200 }),
    ];
    assert.deepEqual(sortEvents(events, 'price').map((e) => e.id), ['paid', 'no-tiers']);
  });
});

describe('S05: sort by date', () => {
  // Given two events on the same day
  // When the attendee sorts by date
  // Then the earlier one comes first, and the two events on the same day stay
  //      in title order.
  it('orders by start time, then by title for the same day', () => {
    const events = [
      summary({ id: 'late', title: 'Zeta Talks', startsAt: '2026-12-05T20:00:00.000Z' }),
      summary({ id: 'same-later-title', title: 'Bravo Expo', startsAt: '2026-12-05T09:00:00.000Z' }),
      summary({ id: 'same-earlier-title', title: 'Alpha Conf', startsAt: '2026-12-05T09:00:00.000Z' }),
      summary({ id: 'first', title: 'Opening Night', startsAt: '2026-12-01T18:00:00.000Z' }),
    ];
    const result = sortEvents(events, 'date');
    assert.deepEqual(
      result.map((e) => e.title),
      ['Opening Night', 'Alpha Conf', 'Bravo Expo', 'Zeta Talks'],
    );
  });

  it('breaks a title tie by id', () => {
    const events = [
      summary({ id: 'b', title: 'Same', startsAt: '2026-12-05T09:00:00.000Z' }),
      summary({ id: 'a', title: 'Same', startsAt: '2026-12-05T09:00:00.000Z' }),
    ];
    assert.deepEqual(sortEvents(events, 'date').map((e) => e.id), ['a', 'b']);
  });
});

describe('S05: filter by date', () => {
  // Given an event at 5 PM on 5 December
  // When the attendee filters up to the date 2026-12-05
  // Then that event is included.
  it('includes a 5 PM event when filtering up to that date', () => {
    const events = [summary({ startsAt: '2026-12-05T17:00:00.000Z' })];
    assert.equal(filterEvents(events, { to: '2026-12-05' }).length, 1);
  });

  it('excludes the next day', () => {
    const events = [summary({ startsAt: '2026-12-06T00:00:00.000Z' })];
    assert.equal(filterEvents(events, { to: '2026-12-05' }).length, 0);
  });

  it('treats from and to as inclusive of both ends', () => {
    const events = [
      summary({ id: 'before', startsAt: '2026-12-04T23:59:59.000Z' }),
      summary({ id: 'on-from', startsAt: '2026-12-05T00:00:00.000Z' }),
      summary({ id: 'on-to', startsAt: '2026-12-07T23:00:00.000Z' }),
      summary({ id: 'after', startsAt: '2026-12-08T00:00:00.000Z' }),
    ];
    const result = filterEvents(events, { from: '2026-12-05', to: '2026-12-07' });
    assert.deepEqual(result.map((e) => e.id), ['on-from', 'on-to']);
  });
});

describe('S05: validation', () => {
  // Given a bad date, a price that is not a whole number, or an unknown sort
  // option, When the attendee searches, Then the request is rejected with VALIDATION.
  it('rejects a bad date', () => {
    codesMatch(() => filterEvents([summary()], { to: 'not-a-date' }), 'VALIDATION');
  });

  it('rejects a date that looks right but is not real', () => {
    codesMatch(() => filterEvents([summary()], { from: '2026-02-31' }), 'VALIDATION');
  });

  it('rejects a fractional price', () => {
    codesMatch(() => filterEvents([summary()], { maxPriceCents: 5000.5 }), 'VALIDATION');
  });

  it('rejects a negative price', () => {
    codesMatch(() => filterEvents([summary()], { maxPriceCents: -1 }), 'VALIDATION');
  });

  it('rejects an unknown sort option', () => {
    codesMatch(() => sortEvents([summary()], 'cheapest'), 'VALIDATION');
  });

  it('rejects a non-array list', () => {
    codesMatch(() => filterEvents('nope', {}), 'VALIDATION');
  });
});

describe('S05: inputs are never mutated', () => {
  // Given any list of events
  // When it is searched, filtered or sorted
  // Then the original list is unchanged.
  it('leaves the original list order and contents untouched', () => {
    const events = [
      summary({ id: 'c', title: 'Charlie', startsAt: '2026-12-09T09:00:00.000Z' }),
      summary({ id: 'a', title: 'Alpha', startsAt: '2026-12-01T09:00:00.000Z' }),
      summary({ id: 'b', title: 'Bravo', startsAt: '2026-12-05T09:00:00.000Z' }),
    ];
    const before = events.map((e) => e.id);

    searchEvents(events, { q: 'a' }, 'date');
    filterEvents(events, { city: 'Lagos' });
    sortEvents(events, 'price');

    assert.deepEqual(events.map((e) => e.id), before);
    // Same objects, same order: not even shallow-copied into place.
    assert.deepEqual(events.map((e) => e.id), ['c', 'a', 'b']);
  });

  it('returns a different array instance', () => {
    const events = [summary()];
    assert.notEqual(sortEvents(events, 'date'), events);
    assert.notEqual(filterEvents(events, {}), events);
  });
});

describe('S05: availability filter', () => {
  it('keeps only events with seats when onlyAvailable is set', () => {
    const events = [
      summary({ id: 'open', seatsLeft: 3 }),
      summary({ id: 'full', seatsLeft: 0 }),
    ];
    assert.deepEqual(filterEvents(events, { onlyAvailable: true }).map((e) => e.id), ['open']);
  });
});
