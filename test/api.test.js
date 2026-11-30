import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { buildApp } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

// The real server on an OS-chosen port. A service-level test would skip the
// routing, header handling and JSON framing, which is most of what an API is.
//
// From Build 7 every call carries a real signed token. These tests are kept on
// tokens rather than a stub header so they keep proving the guard actually runs.
const SECRET = 'test-secret-that-is-at-least-32-characters-long';

let server;
let base;
let repository;
let gateway;
let organizerToken;
let attendeeToken;

async function call(method, path, { token, body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.authorization = `Bearer ${token}`;
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  let json;
  try {
    json = text === '' ? null : JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, body: json, text };
}

// One published event with a tier, which most tests need.
async function seedEvent({ capacity = 3, priceCents = 500_000, title = 'Lagos Tech Meetup', city = 'Lagos', startsAt = '2026-12-05T17:00:00Z' } = {}) {
  const event = await call('POST', '/api/events', {
    token: organizerToken,
    body: { title, city, venue: 'Yaba Hub', startsAt },
  });
  const tier = await call('POST', `/api/events/${event.body.id}/tiers`, {
    token: organizerToken,
    body: { name: 'General', priceCents, capacity },
  });
  await call('POST', `/api/events/${event.body.id}/publish`, { token: organizerToken });
  return { eventId: event.body.id, tierId: tier.body.id };
}

before(async () => {
  repository = createMemoryRepository();
  gateway = createMockPaymentGateway();
  const app = buildApp({
    repository,
    paymentGateway: gateway,
    logger: { error: () => {} },
    secret: SECRET,
  });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  // Wipe the data but keep using the same server. Tokens are reissued each time
  // because reset() also clears the users the tokens point at.
  await repository.reset();
  const organizer = await call('POST', '/api/auth/signup', {
    body: { email: `org-${Date.now()}-${Math.random()}@example.test`, password: 'correct horse', role: 'organizer' },
  });
  const attendee = await call('POST', '/api/auth/signup', {
    body: { email: `ada-${Date.now()}-${Math.random()}@example.test`, password: 'correct horse', role: 'attendee' },
  });
  organizerToken = organizer.body.token;
  attendeeToken = attendee.body.token;
  call.lastOrganizerId = organizer.body.user.id;
  call.lastAttendeeId = attendee.body.user.id;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('S02 via the API: create an event', () => {
  it('creates a draft and hides it from the public list', async () => {
    const created = await call('POST', '/api/events', {
      token: organizerToken,
      body: { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Transcorp', startsAt: '2026-12-06T19:00:00Z' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'draft');
    assert.ok(created.body.id);

    const list = await call('GET', '/api/events');
    assert.deepEqual(list.body.events, []);
  });

  it('rejects a missing title with VALIDATION', async () => {
    const res = await call('POST', '/api/events', {
      token: organizerToken,
      body: { city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION');
  });

  it('rejects a bad date with VALIDATION', async () => {
    const res = await call('POST', '/api/events', {
      token: organizerToken,
      body: { title: 'T', city: 'Lagos', startsAt: 'not-a-date' },
    });
    assert.equal(res.body.error.code, 'VALIDATION');
  });

  it('refuses an event created without a token', async () => {
    const res = await call('POST', '/api/events', {
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });
});

describe('S03 via the API: ticket tiers', () => {
  it('adds a tier with nothing sold', async () => {
    const event = await call('POST', '/api/events', {
      token: organizerToken,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    const tier = await call('POST', `/api/events/${event.body.id}/tiers`, {
      token: organizerToken,
      body: { name: 'General', priceCents: 500_000, capacity: 100 },
    });
    assert.equal(tier.status, 201);
    assert.equal(tier.body.sold, 0);
    assert.equal(tier.body.capacity, 100);
    assert.equal(tier.body.priceCents, 500_000);
  });

  it('rejects a fractional price and a capacity below 1', async () => {
    const event = await call('POST', '/api/events', {
      token: organizerToken,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    for (const body of [
      { name: 'G', priceCents: 100.5, capacity: 10 },
      { name: 'G', priceCents: 100, capacity: 0 },
    ]) {
      const res = await call('POST', `/api/events/${event.body.id}/tiers`, { token: organizerToken, body });
      assert.equal(res.body.error.code, 'VALIDATION');
    }
  });

  it('returns NOT_FOUND for an unknown event, with a 404 status', async () => {
    const res = await call('POST', '/api/events/no-such-event/tiers', {
      token: organizerToken,
      body: { name: 'G', priceCents: 100, capacity: 1 },
    });
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });
});

describe('S04 via the API: publish', () => {
  it('publishes and makes the event searchable', async () => {
    const { eventId } = await seedEvent({ title: 'Abuja Jazz Night' });
    const list = await call('GET', '/api/events?q=JAZZ');
    assert.deepEqual(list.body.events.map((e) => e.id), [eventId]);
  });

  it('refuses to publish an event with no tiers', async () => {
    const event = await call('POST', '/api/events', {
      token: organizerToken,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    const res = await call('POST', `/api/events/${event.body.id}/publish`, { token: organizerToken });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INVALID_STATE');
  });
});

describe('S05 via the API: search, filter and sort', () => {
  it('filters by city ignoring case', async () => {
    await seedEvent({ title: 'Lagos Tech Meetup', city: 'Lagos' });
    await seedEvent({ title: 'Abuja Jazz Night', city: 'Abuja' });
    const res = await call('GET', '/api/events?city=lagos');
    assert.deepEqual(res.body.events.map((e) => e.title), ['Lagos Tech Meetup']);
  });

  it('filters by max price and sorts cheapest first', async () => {
    await seedEvent({ title: 'Cheap', priceCents: 100_000 });
    await seedEvent({ title: 'Pricey', priceCents: 900_000 });
    const res = await call('GET', '/api/events?maxPriceCents=500000&sortBy=price');
    assert.deepEqual(res.body.events.map((e) => e.title), ['Cheap']);
  });

  it('rejects a non-numeric price', async () => {
    const res = await call('GET', '/api/events?maxPriceCents=abc');
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION');
  });

  it('rejects an unknown sort option', async () => {
    const res = await call('GET', '/api/events?sortBy=cheapest');
    assert.equal(res.body.error.code, 'VALIDATION');
  });

  it('filters by date range', async () => {
    await seedEvent({ title: 'OnTheDay' });
    const res = await call('GET', '/api/events?from=2026-12-05&to=2026-12-05');
    assert.deepEqual(res.body.events.map((e) => e.title), ['OnTheDay']);
  });
});

describe('S06 via the API: book tickets', () => {
  it('creates a pending booking and takes the seats', async () => {
    const { tierId } = await seedEvent({ capacity: 3, priceCents: 250_000 });
    const res = await call('POST', '/api/bookings', {
      token: attendeeToken,
      body: { tierId, quantity: 2 },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'pending');
    assert.equal(res.body.amountCents, 500_000);
    assert.ok(res.body.reference);

    const event = await call('GET', `/api/events`);
    assert.equal(event.body.events[0].seatsLeft, 1);
  });

  it('rejects a sold-out request with SOLD_OUT and 409', async () => {
    const { tierId } = await seedEvent({ capacity: 1 });
    await call('POST', '/api/bookings', { token: attendeeToken, body: { tierId, quantity: 1 } });
    const res = await call('POST', '/api/bookings', { token: attendeeToken, body: { tierId, quantity: 1 } });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'SOLD_OUT');
  });

  it('rejects an invalid quantity', async () => {
    const { tierId } = await seedEvent();
    for (const quantity of [0, -1, 1.5, 11]) {
      const res = await call('POST', '/api/bookings', { token: attendeeToken, body: { tierId, quantity } });
      assert.equal(res.body.error.code, 'VALIDATION');
    }
  });
});

describe('S07 via the API: pay with a mock card', () => {
  async function pendingBooking(capacity = 3) {
    const { tierId } = await seedEvent({ capacity });
    const booking = await call('POST', '/api/bookings', {
      token: attendeeToken,
      body: { tierId, quantity: 1 },
    });
    return booking.body.reference;
  }

  it('marks a pending booking paid and shows the reference', async () => {
    const reference = await pendingBooking();
    const res = await call('POST', `/api/bookings/${reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4242424242424242' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'paid');
    assert.equal(res.body.reference, reference);
  });

  it('leaves a declined booking pending, so the attendee can retry', async () => {
    const reference = await pendingBooking();
    const declined = await call('POST', `/api/bookings/${reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4000000000000002' },
    });
    assert.equal(declined.status, 402);
    assert.equal(declined.body.error.code, 'PAYMENT_DECLINED');

    const after = await call('GET', `/api/bookings/${reference}`, { token: attendeeToken });
    assert.equal(after.body.status, 'pending', 'a declined card changes nothing');

    // The retry succeeds, which proves the booking was left usable.
    const retry = await call('POST', `/api/bookings/${reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4242424242424242' },
    });
    assert.equal(retry.body.status, 'paid');
  });

  it('refuses to pay for a cancelled booking', async () => {
    const reference = await pendingBooking();
    await call('POST', `/api/bookings/${reference}/cancel`, { token: attendeeToken });

    const res = await call('POST', `/api/bookings/${reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4242424242424242' },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INVALID_TRANSITION');
  });

  it('refuses a second payment and charges the card only once', async () => {
    const reference = await pendingBooking();
    const before = gateway.chargeCount;

    await call('POST', `/api/bookings/${reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4242424242424242' },
    });
    const second = await call('POST', `/api/bookings/${reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4242424242424242' },
    });

    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'INVALID_TRANSITION');
    // The refused attempt must not reach the gateway at all.
    assert.equal(gateway.chargeCount - before, 1, 'the card must be charged once');
  });

  it('does not let a stranger pay for someone else\'s booking', async () => {
    const reference = await pendingBooking();
    // A different, valid attendee: the token is good, the booking is not theirs.
    const stranger = await call('POST', '/api/auth/signup', {
      body: { email: `stranger-${Date.now()}@example.test`, password: 'correct horse', role: 'attendee' },
    });
    const res = await call('POST', `/api/bookings/${reference}/pay`, {
      token: stranger.body.token,
      body: { cardNumber: '4242424242424242' },
    });
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });
});

describe('Build 4: cancel an unpaid booking', () => {
  it('releases the seats', async () => {
    const { tierId } = await seedEvent({ capacity: 3 });
    const booking = await call('POST', '/api/bookings', { token: attendeeToken, body: { tierId, quantity: 2 } });
    const cancelled = await call('POST', `/api/bookings/${booking.body.reference}/cancel`, { token: attendeeToken });
    assert.equal(cancelled.body.status, 'cancelled');

    const event = await call('GET', '/api/events');
    assert.equal(event.body.events[0].seatsLeft, 3);
  });

  it('cancels and refunds a paid booking (Build 8 replaces the Build 4 rule)', async () => {
    // Build 4 refused this. Build 8 makes it the point of the build: a paid
    // booking can be cancelled, and the refund follows the policy.
    const { tierId } = await seedEvent({ priceCents: 100_000, startsAt: '2026-12-05T17:00:00Z' });
    const booking = await call('POST', '/api/bookings', { token: attendeeToken, body: { tierId, quantity: 1 } });
    await call('POST', `/api/bookings/${booking.body.reference}/pay`, {
      token: attendeeToken,
      body: { cardNumber: '4242424242424242' },
    });

    const res = await call('POST', `/api/bookings/${booking.body.reference}/cancel`, { token: attendeeToken });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'refunded');
  });
});

describe('Build 4: one error shape everywhere', () => {
  it('returns {error:{code,message}} for every failure', async () => {
    const failures = [
      await call('GET', '/api/nope'),
      await call('GET', '/api/events?sortBy=cheapest'),
      await call('POST', '/api/events', { body: '{not json' }),
      await call('POST', '/api/events', { body: { title: 'T' } }),
      await call('GET', '/api/bookings/NOPE123', { token: attendeeToken }),
    ];
    for (const res of failures) {
      assert.deepEqual(Object.keys(res.body), ['error'], 'only an error key');
      assert.ok(Number.isInteger(res.status) && res.status >= 400, 'a 4xx/5xx status');
      assert.equal(typeof res.body.error.code, 'string');
      assert.equal(typeof res.body.error.message, 'string');
    }
  });

  it('never sends a stack trace', async () => {
    const res = await call('GET', '/api/bookings/NOPE123', { token: attendeeToken });
    assert.ok(!/\bat\s+.*:\d+:\d+/.test(res.text));
  });
});
