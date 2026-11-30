import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { signTicket, verifyTicket, TicketError } from '../src/lib/ticketToken.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { SECURITY_HEADERS } from '../src/http/securityHeaders.js';
import { DomainError } from '../src/domain/errors.js';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const TICKET_SECRET = 'ticket-secret-at-least-32-characters-long';
const LOGIN_SECRET = 'login-secret-different-from-the-ticket-one';

async function setup({ capacity = 3, useSqlite = true } = {}) {
  const clock = createClock(NOW);
  const db = useSqlite ? openDatabase(':memory:') : null;
  if (db) {
    db.prepare('INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)')
      .run('org', 'Org', 'org@example.test', 'organizer');
  }
  const repository = useSqlite ? createSqliteRepository(db) : createMemoryRepository();
  const paymentGateway = createMockPaymentGateway();
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway, clock });
  const checkinService = createCheckinService({ repository, ticketSecret: TICKET_SECRET, clock });

  const event = await eventService.createEvent({
    title: 'Door Test', city: 'Lagos', venue: 'Hall',
    startsAt: new Date(NOW + 10 * 86400_000).toISOString(), organizerId: 'org',
  });
  const tier = await eventService.addTier(event.id, { name: 'General', priceCents: 100_000, capacity });
  await eventService.publish(event.id);

  return { clock, db, repository, paymentGateway, eventService, bookingService, checkinService, event, tier };
}

async function paidTicket(ctx, userId = 'ada', quantity = 1) {
  const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId, quantity });
  await ctx.bookingService.pay(booking.reference, { userId, cardNumber: '4242424242424242' });
  return ctx.repository.getBookingByReference(booking.reference);
}

const codeIs = (code) => (error) => error instanceof DomainError && error.code === code;

// --- S14 ---------------------------------------------------------------------
describe('S14: a staff member scans a ticket', () => {
  it('checks a paid booking in and records the time', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    ctx.clock.advanceMinutes(30);
    const result = await ctx.checkinService.scan({ code, staffId: 'staff-1' });

    assert.equal(result.reference, booking.reference);
    assert.ok(result.checkedInAt, 'a check-in time was recorded');

    const stored = await ctx.repository.getBookingByReference(booking.reference);
    assert.equal(stored.status, 'checked_in');
    assert.equal(stored.checkedInAt, result.checkedInAt);
    assert.equal(stored.checkedInBy, 'staff-1');
  });

  it('rejects a ticket for a different event', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    await assert.rejects(
      () => ctx.checkinService.scan({ code, staffId: 'staff-1', eventId: 'some-other-event' }),
      codeIs('WRONG_EVENT'),
    );

    // The ticket is still usable at the right door.
    const stored = await ctx.repository.getBookingByReference(booking.reference);
    assert.equal(stored.status, 'paid');
  });

  it('accepts the ticket at its own event', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    const result = await ctx.checkinService.scan({
      code, staffId: 'staff-1', eventId: ctx.event.id,
    });
    assert.equal(result.reference, booking.reference);
  });
});

// --- S15 ---------------------------------------------------------------------
describe('S15: forged, repeated and dead tickets are refused', () => {
  it('rejects a made-up code', async () => {
    const ctx = await setup();
    await assert.rejects(
      () => ctx.checkinService.scan({ code: 'not-a-real-code', staffId: 'staff-1' }),
      codeIs('INVALID'),
    );
  });

  it('rejects a code whose payload was edited', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    // Point the payload at a different booking and keep the old signature.
    const [, signature] = code.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ ref: 'SOMEONEELSE', iat: 1 })).toString('base64url');

    await assert.rejects(
      () => ctx.checkinService.scan({ code: `${forgedPayload}.${signature}`, staffId: 'staff-1' }),
      codeIs('INVALID'),
    );
  });

  it('rejects a code signed with the wrong secret', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    // In particular: signed with the LOGIN secret. The two secrets are separate on
    // purpose, so a leaked login secret cannot mint a ticket and vice versa.
    const code = signTicket({ reference: booking.reference }, { secret: LOGIN_SECRET, now: () => NOW });

    await assert.rejects(
      () => ctx.checkinService.scan({ code, staffId: 'staff-1' }),
      codeIs('INVALID'),
    );
  });

  it('rejects a booking reference used directly as a code', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);

    // Knowing the reference must not be enough to get in.
    await assert.rejects(
      () => ctx.checkinService.scan({ code: booking.reference, staffId: 'staff-1' }),
      codeIs('INVALID'),
    );
  });

  it('rejects a second scan and says when it was first used', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    await ctx.checkinService.scan({ code, staffId: 'staff-1' });
    ctx.clock.advanceMinutes(5);

    await assert.rejects(
      () => ctx.checkinService.scan({ code, staffId: 'staff-2' }),
      (error) => {
        assert.ok(error instanceof DomainError);
        assert.equal(error.code, 'DUPLICATE');
        assert.ok(error.details.checkedInAt, 'the first use time is reported');
        return true;
      },
    );
  });

  it('rejects the code of a cancelled booking', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    await ctx.bookingService.cancel(booking.reference, { userId: 'ada' });

    await assert.rejects(
      () => ctx.checkinService.scan({ code, staffId: 'staff-1' }),
      (error) => error.code === 'INVALID' && /refunded|cancelled/.test(error.message),
    );
  });

  it('rejects an unpaid booking', async () => {
    const ctx = await setup();
    const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'ada', quantity: 1 });
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    await assert.rejects(
      () => ctx.checkinService.scan({ code, staffId: 'staff-1' }),
      codeIs('INVALID'),
    );
  });
});

describe('S15: two staff scanning at once', () => {
  for (const [label, useSqlite] of [['sqlite', true], ['memory', false]]) {
    it(`admits exactly one with ${label}`, async () => {
      const ctx = await setup({ useSqlite });
      const booking = await paidTicket(ctx);
      const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

      // Both fired without awaiting in between, so they overlap.
      const results = await Promise.allSettled([
        ctx.checkinService.scan({ code, staffId: 'staff-1' }),
        ctx.checkinService.scan({ code, staffId: 'staff-2' }),
      ]);

      const admitted = results.filter((r) => r.status === 'fulfilled');
      const refused = results.filter((r) => r.status === 'rejected');

      assert.equal(admitted.length, 1, 'exactly one is admitted');
      assert.equal(refused.length, 1, 'the other is refused');
      assert.equal(refused[0].reason.code, 'DUPLICATE');
    });
  }

  it('admits exactly one across ten simultaneous scans', async () => {
    const ctx = await setup();
    const booking = await paidTicket(ctx);
    const code = signTicket({ reference: booking.reference }, { secret: TICKET_SECRET, now: () => NOW });

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        ctx.checkinService.scan({ code, staffId: `staff-${i}` })),
    );

    const admitted = results.filter((r) => r.status === 'fulfilled');
    assert.equal(admitted.length, 1, 'one door, one admittance');
  });
});

// --- the token itself --------------------------------------------------------
describe('S15: the ticket token', () => {
  it('round-trips a reference and carries no personal data', () => {
    const code = signTicket({ reference: 'ABCD1234' }, { secret: TICKET_SECRET, now: () => NOW });
    const claims = verifyTicket(code, { secret: TICKET_SECRET });

    assert.equal(claims.reference, 'ABCD1234');
    const payload = JSON.parse(Buffer.from(code.split('.')[0], 'base64url').toString());
    assert.deepEqual(Object.keys(payload).sort(), ['iat', 'ref'], 'only a reference and a time');
  });

  it('is short enough for a QR code', () => {
    const code = signTicket({ reference: 'ABCD1234' }, { secret: TICKET_SECRET, now: () => NOW });
    assert.ok(code.length < 120, `code is ${code.length} characters`);
  });

  it('rejects a truncated or empty code', () => {
    for (const bad of ['', '   ', 'a', 'a.b.c', 'nonsense']) {
      assert.throws(() => verifyTicket(bad, { secret: TICKET_SECRET }), TicketError);
    }
  });
});

// --- security extras ---------------------------------------------------------
describe('Build 9: security headers', () => {
  it('locks scripts to this origin and forbids inline', () => {
    const csp = SECURITY_HEADERS['content-security-policy'];
    assert.match(csp, /script-src 'self'/);
    assert.ok(!csp.includes("'unsafe-inline'") || !/script-src[^;]*'unsafe-inline'/.test(csp),
      'inline scripts must not be allowed');
    assert.ok(!csp.includes("'unsafe-eval'"), 'eval must not be allowed');
  });

  it('sets the headers that stop sniffing, framing and referrer leaks', () => {
    assert.equal(SECURITY_HEADERS['x-content-type-options'], 'nosniff');
    assert.equal(SECURITY_HEADERS['referrer-policy'], 'no-referrer');
    assert.equal(SECURITY_HEADERS['x-frame-options'], 'DENY');
  });
});

describe('Build 9: rate limiting', () => {
  it('allows up to the limit and then refuses', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 3, windowMs: 1000, now: () => now });

    for (let i = 0; i < 3; i += 1) {
      assert.equal(limiter.check('ip').allowed, true, `attempt ${i + 1}`);
    }
    const refused = limiter.check('ip');
    assert.equal(refused.allowed, false);
    assert.ok(refused.retryAfterSeconds >= 1);
  });

  it('counts each address separately', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
    assert.equal(limiter.check('a').allowed, true);
    assert.equal(limiter.check('b').allowed, true, 'a different address has its own allowance');
    assert.equal(limiter.check('a').allowed, false);
  });

  it('forgets counts once the window passes', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => now });
    assert.equal(limiter.check('a').allowed, true);
    assert.equal(limiter.check('a').allowed, false);
    now = 1001;
    assert.equal(limiter.check('a').allowed, true, 'a new window starts over');
  });

  it('reset clears a key', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
    limiter.check('a');
    limiter.reset('a');
    assert.equal(limiter.check('a').allowed, true);
  });
});

// --- the secret must not have a default --------------------------------------
describe('Build 9: secrets', () => {
  it('refuses to sign tickets without a ticket secret', async () => {
    const { loadTicketSecret } = await import('../src/lib/ticketToken.js');
    assert.throws(() => loadTicketSecret({}), /TICKET_SECRET/);
    assert.throws(() => loadTicketSecret({ TICKET_SECRET: 'too-short' }), /at least 32/);
    assert.equal(loadTicketSecret({ TICKET_SECRET }), TICKET_SECRET);
  });
});
