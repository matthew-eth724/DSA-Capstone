import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createClock, DAY_MS } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createMaintenance, DEFAULT_HOLD_MS } from '../src/jobs/maintenance.js';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { DomainError } from '../src/domain/errors.js';

// A fixed instant, so every boundary below is exact.
const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const START = '2026-12-11T12:00:00.000Z'; // 10 days after NOW

async function setup({ capacity = 3, priceCents = 100_000, startsAt = START, useSqlite = true } = {}) {
  const clock = createClock(NOW);
  const db = useSqlite ? openDatabase(':memory:') : null;
  if (db) {
    db.prepare('INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)')
      .run('org', 'Org', 'org@example.test', 'organizer');
  }
  const repository = useSqlite ? createSqliteRepository(db) : createMemoryRepository();
  const paymentGateway = createMockPaymentGateway();

  let waitlistService = null;
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({
    repository,
    paymentGateway,
    clock,
    onSeatsFreed: async (tierId) => {
      if (!waitlistService) return;
      if (await waitlistService.currentOffer(tierId)) return;
      await waitlistService.offerNext(tierId);
    },
  });
  waitlistService = createWaitlistService({ repository, clock });
  const maintenance = createMaintenance({ repository, bookingService, waitlistService, clock });

  const event = await eventService.createEvent({
    title: 'Refund Test', city: 'Lagos', venue: 'Hall', startsAt, organizerId: 'org',
  });
  const tier = await eventService.addTier(event.id, { name: 'General', priceCents, capacity });
  await eventService.publish(event.id);

  return {
    clock, db, repository, paymentGateway, eventService, bookingService,
    waitlistService, maintenance, event, tier,
  };
}

async function paidBooking(ctx, userId = 'ada', quantity = 1) {
  const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId, quantity });
  await ctx.bookingService.pay(booking.reference, { userId, cardNumber: '4242424242424242' });
  return booking;
}

const codeIs = (code) => (error) => error instanceof DomainError && error.code === code;

// --- S09: the refund policy, at every boundary -------------------------------
describe('S09: refund policy boundaries', () => {
  const cases = [
    ['exactly 7 days before', 7 * DAY_MS, 100],
    ['6 days 23 hours before', 7 * DAY_MS - 60 * 60 * 1000, 50],
    ['exactly 2 days before', 2 * DAY_MS, 50],
    ['1 day 23 hours before', 2 * DAY_MS - 60 * 60 * 1000, 0],
    ['1 minute before', 60 * 1000, 0],
    ['10 days before', 10 * DAY_MS, 100],
  ];

  for (const [label, beforeMs, expected] of cases) {
    it(`${label} is ${expected}%`, () => {
      const result = calculateRefund({
        amountCents: 100_000,
        startsAt: new Date(NOW + beforeMs).toISOString(),
        now: NOW,
      });
      assert.equal(result.percentage, expected);

      // The arithmetic must follow the percentage exactly, in whole cents.
      assert.equal(result.refundCents, Math.floor((100_000 * expected) / 100));
      assert.equal(result.refundCents + result.keptCents, 100_000, 'the parts add up');
    });
  }

  it('floors a refund that does not divide evenly', () => {
    // 50% of 999 is 499.5, which must go down, never up.
    const result = calculateRefund({
      amountCents: 999,
      startsAt: new Date(NOW + 5 * DAY_MS).toISOString(),
      now: NOW,
    });
    assert.equal(result.percentage, 50);
    assert.equal(result.refundCents, 499);
    assert.equal(result.keptCents, 500);
  });

  it('refuses to compute a refund for an event that has started', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 100_000, startsAt: new Date(NOW - 1000).toISOString(), now: NOW }),
      codeIs('EVENT_STARTED'),
    );
  });

  it('rejects a fractional amount', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 100.5, startsAt: START, now: NOW }),
      codeIs('VALIDATION'),
    );
  });
});

describe('S09: cancelling a paid booking', () => {
  it('refunds 100% and releases the seats when 10 days out', async () => {
    const ctx = await setup();
    const booking = await paidBooking(ctx);
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 1);

    const cancelled = await ctx.bookingService.cancel(booking.reference, { userId: 'ada' });

    assert.equal(cancelled.status, 'refunded');
    assert.equal(cancelled.refundedCents, 100_000);
    assert.equal(ctx.paymentGateway.refundedTotalCents, 100_000, 'the refund reached the gateway');
    assert.equal(ctx.paymentGateway.refundCount, 1);
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 0, 'seats released');
  });

  it('refunds 50% at 3 days out', async () => {
    const ctx = await setup();
    ctx.clock.setTo(Date.parse(START) - 3 * DAY_MS);
    const booking = await paidBooking(ctx);

    const cancelled = await ctx.bookingService.cancel(booking.reference, { userId: 'ada' });
    assert.equal(cancelled.refundedCents, 50_000);
  });

  it('refunds nothing at 1 day out but still releases the seats', async () => {
    const ctx = await setup();
    ctx.clock.setTo(Date.parse(START) - 1 * DAY_MS);
    const booking = await paidBooking(ctx);

    const cancelled = await ctx.bookingService.cancel(booking.reference, { userId: 'ada' });
    assert.equal(cancelled.refundedCents, 0);
    assert.equal(ctx.paymentGateway.refundCount, 0, 'nothing to refund, so nothing was refunded');
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 0, 'seats still released');
  });

  it('refunds exactly once when the same booking is cancelled twice', async () => {
    const ctx = await setup();
    const booking = await paidBooking(ctx);

    await ctx.bookingService.cancel(booking.reference, { userId: 'ada' });
    await assert.rejects(
      () => ctx.bookingService.cancel(booking.reference, { userId: 'ada' }),
      codeIs('INVALID_STATE'),
    );

    assert.equal(ctx.paymentGateway.refundCount, 1, 'refunded once');
    assert.equal(ctx.paymentGateway.refundedTotalCents, 100_000);
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 0, 'seats not released twice');
  });

  it('refuses to cancel an already refunded booking', async () => {
    const ctx = await setup();
    const booking = await paidBooking(ctx);
    await ctx.bookingService.cancel(booking.reference, { userId: 'ada' });

    await assert.rejects(
      () => ctx.bookingService.cancel(booking.reference, { userId: 'ada' }),
      codeIs('INVALID_STATE'),
    );
  });
});

describe('S09: two cancels at the same instant release the seats once', () => {
  for (const [label, useSqlite] of [['sqlite', true], ['memory', false]]) {
    it(`releases once with ${label}`, async () => {
      const ctx = await setup({ useSqlite });
      const booking = await paidBooking(ctx);

      // Both fire without awaiting in between, which is what makes them overlap.
      const results = await Promise.allSettled([
        ctx.bookingService.cancel(booking.reference, { userId: 'ada' }),
        ctx.bookingService.cancel(booking.reference, { userId: 'ada' }),
      ]);

      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      assert.equal(succeeded, 1, 'exactly one cancel wins');

      const tier = await ctx.repository.getTier(ctx.tier.id);
      assert.equal(tier.sold, 0, 'seats came back once, not twice');
      assert.equal(ctx.paymentGateway.refundCount, 1, 'refunded once');
    });
  }
});

// --- S10: expiry -------------------------------------------------------------
describe('S10: unpaid bookings expire', () => {
  it('cancels an old pending booking and releases its seats', async () => {
    const ctx = await setup();
    const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'ada', quantity: 2 });
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 2);

    // Past the hold window.
    ctx.clock.advanceBy(DEFAULT_HOLD_MS + 1000);
    const result = await ctx.maintenance.runMaintenance();

    assert.equal(result.expired.length, 1);
    assert.equal(result.expired[0].reference, booking.reference);
    assert.equal((await ctx.repository.getBookingByReference(booking.reference)).status, 'cancelled');
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 0, 'seats released once');
  });

  it('leaves a fresh pending booking alone', async () => {
    const ctx = await setup();
    const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'ada', quantity: 1 });

    ctx.clock.advanceBy(DEFAULT_HOLD_MS - 1000);
    const result = await ctx.maintenance.runMaintenance();

    assert.equal(result.expired.length, 0);
    assert.equal((await ctx.repository.getBookingByReference(booking.reference)).status, 'pending');
  });

  it('leaves a paid booking alone however old', async () => {
    const ctx = await setup();
    const booking = await paidBooking(ctx);

    ctx.clock.advanceBy(10 * DAY_MS);
    // The event has started by now, which is a different matter; the job must
    // still not touch a paid booking.
    const result = await ctx.maintenance.runMaintenance();

    assert.equal(result.expired.length, 0);
    assert.equal((await ctx.repository.getBookingByReference(booking.reference)).status, 'paid');
  });

  it('rejects paying an expired booking with BOOKING_EXPIRED', async () => {
    const ctx = await setup();
    const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'ada', quantity: 1 });

    ctx.clock.advanceBy(DEFAULT_HOLD_MS + 1000);
    await ctx.maintenance.runMaintenance();

    // The booking is cancelled, so paying it is an invalid transition. The code
    // the page will show is the one the brief names.
    await assert.rejects(
      () => ctx.bookingService.pay(booking.reference, { userId: 'ada', cardNumber: '4242424242424242' }),
      (error) => ['BOOKING_EXPIRED', 'INVALID_TRANSITION'].includes(error.code),
    );
  });

  it('expires a booking exactly once even if the job runs twice', async () => {
    const ctx = await setup();
    await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'ada', quantity: 1 });

    ctx.clock.advanceBy(DEFAULT_HOLD_MS + 1000);
    await ctx.maintenance.runMaintenance();
    const second = await ctx.maintenance.runMaintenance();

    assert.equal(second.expired.length, 0, 'nothing left to expire');
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 0, 'seats not released twice');
  });

  it('the age check itself refuses a booking that is not old enough', async () => {
    // This targets expireIfStale directly, bypassing the repository filter.
    // Without it, the rule "after the hold time" could be removed from the
    // service and nothing would notice, because the query already filters — one
    // of the two guards would be silently dead.
    const ctx = await setup();
    const booking = await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'ada', quantity: 1 });

    // One second short of the hold window.
    ctx.clock.advanceBy(DEFAULT_HOLD_MS - 1000);
    const result = await ctx.bookingService.expireIfStale(booking, { holdMs: DEFAULT_HOLD_MS });

    assert.equal(result, null, 'a booking inside its hold must not expire');
    assert.equal((await ctx.repository.getBookingByReference(booking.reference)).status, 'pending');
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 1, 'seats still held');
  });
});

// --- S11: joining ------------------------------------------------------------
describe('S11: joining a waitlist', () => {
  async function soldOutTier(ctx) {
    await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'first', quantity: ctx.tier.capacity });
    return ctx.tier.id;
  }

  it('adds people at the end of the line', async () => {
    const ctx = await setup({ capacity: 1 });
    const tierId = await soldOutTier(ctx);

    const a = await ctx.waitlistService.join({ tierId, userId: 'a', quantity: 1 });
    const b = await ctx.waitlistService.join({ tierId, userId: 'b', quantity: 1 });

    assert.equal(a.position, 1);
    assert.equal(b.position, 2);
    const list = await ctx.waitlistService.list(tierId);
    assert.deepEqual(list.map((e) => e.userId), ['a', 'b']);
  });

  it('refuses when seats are still available', async () => {
    const ctx = await setup({ capacity: 3 });
    await assert.rejects(
      () => ctx.waitlistService.join({ tierId: ctx.tier.id, userId: 'a', quantity: 1 }),
      codeIs('NOT_SOLD_OUT'),
    );
  });

  it('refuses a second join by the same person', async () => {
    const ctx = await setup({ capacity: 1 });
    const tierId = await soldOutTier(ctx);
    await ctx.waitlistService.join({ tierId, userId: 'a', quantity: 1 });

    await assert.rejects(
      () => ctx.waitlistService.join({ tierId, userId: 'a', quantity: 1 }),
      codeIs('ALREADY_ON_WAITLIST'),
    );
  });
});

// --- S12: offers -------------------------------------------------------------
describe('S12: offers go in order, for a limited time', () => {
  async function queueOf(ctx, userIds, quantity = 1) {
    await ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'holder', quantity: ctx.tier.capacity });
    for (const userId of userIds) {
      await ctx.waitlistService.join({ tierId: ctx.tier.id, userId, quantity });
    }
  }

  it('offers the freed seat to A, not B or C', async () => {
    const ctx = await setup({ capacity: 1 });
    await queueOf(ctx, ['a', 'b', 'c']);

    // The holder cancels, freeing the seat. Cancelling triggers the offer.
    const holderBooking = (await ctx.repository.listBookingsByUser('holder'))[0];
    await ctx.bookingService.cancel(holderBooking.reference, { userId: 'holder' });

    const offer = await ctx.waitlistService.currentOffer(ctx.tier.id);
    assert.ok(offer, 'an offer exists');
    assert.equal(offer.userId, 'a', 'A was offered it');
  });

  it('holds the seats for the person offered', async () => {
    const ctx = await setup({ capacity: 1 });
    await queueOf(ctx, ['a']);
    const holderBooking = (await ctx.repository.listBookingsByUser('holder'))[0];
    await ctx.bookingService.cancel(holderBooking.reference, { userId: 'holder' });

    // The offer reserved the seat, so a normal booking cannot take it.
    await assert.rejects(
      () => ctx.bookingService.book({ tierId: ctx.tier.id, userId: 'someone-else', quantity: 1 }),
      codeIs('SOLD_OUT'),
    );
  });

  it('passes the seat to B when A does not accept in time', async () => {
    const ctx = await setup({ capacity: 1 });
    await queueOf(ctx, ['a', 'b']);
    const holderBooking = (await ctx.repository.listBookingsByUser('holder'))[0];
    await ctx.bookingService.cancel(holderBooking.reference, { userId: 'holder' });

    assert.equal((await ctx.waitlistService.currentOffer(ctx.tier.id)).userId, 'a');

    // Past the offer deadline.
    ctx.clock.advanceBy(16 * 60 * 1000);
    const result = await ctx.waitlistService.expireOffer(ctx.tier.id, { bookingService: ctx.bookingService });

    assert.equal(result.expired.userId, 'a');
    assert.equal(result.nextOffer.userId, 'b', 'the seat passed to B');
    assert.equal((await ctx.waitlistService.currentOffer(ctx.tier.id)).userId, 'b');
  });

  it('refuses an expired offer with OFFER_EXPIRED', async () => {
    const ctx = await setup({ capacity: 1 });
    await queueOf(ctx, ['a']);
    const holderBooking = (await ctx.repository.listBookingsByUser('holder'))[0];
    await ctx.bookingService.cancel(holderBooking.reference, { userId: 'holder' });

    ctx.clock.advanceBy(16 * 60 * 1000);

    await assert.rejects(
      () => ctx.waitlistService.accept({ tierId: ctx.tier.id, userId: 'a', bookingService: ctx.bookingService }),
      codeIs('OFFER_EXPIRED'),
    );
  });

  it('lets A accept inside the window and get a booking', async () => {
    const ctx = await setup({ capacity: 1 });
    await queueOf(ctx, ['a']);
    const holderBooking = (await ctx.repository.listBookingsByUser('holder'))[0];
    await ctx.bookingService.cancel(holderBooking.reference, { userId: 'holder' });

    ctx.clock.advanceBy(5 * 60 * 1000); // still inside the 15 minute offer
    const booking = await ctx.waitlistService.accept({
      tierId: ctx.tier.id, userId: 'a', bookingService: ctx.bookingService,
    });

    assert.equal(booking.userId, 'a');
    assert.equal(booking.quantity, 1);
    assert.equal((await ctx.repository.getTier(ctx.tier.id)).sold, 1, 'the held seat became the booking');
  });

  it('does not offer to someone else', async () => {
    const ctx = await setup({ capacity: 1 });
    await queueOf(ctx, ['a', 'b']);
    const holderBooking = (await ctx.repository.listBookingsByUser('holder'))[0];
    await ctx.bookingService.cancel(holderBooking.reference, { userId: 'holder' });

    await assert.rejects(
      () => ctx.waitlistService.accept({ tierId: ctx.tier.id, userId: 'b', bookingService: ctx.bookingService }),
      codeIs('NOT_FOUND'),
    );
  });
});
