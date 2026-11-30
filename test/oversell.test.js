import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';

// One seat, many buyers. The whole point of Build 5.
const BUYERS = 50;

async function setup({ capacity = 1 } = {}) {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)')
    .run('org', 'Org', 'org@example.test', 'organizer');

  const repository = createSqliteRepository(db);
  const eventService = createEventService({ repository });

  const event = await eventService.createEvent({
    title: 'Last Seat Show',
    city: 'Lagos',
    venue: 'One Seat Hall',
    startsAt: '2026-12-20T19:00:00.000Z',
    organizerId: 'org',
  });
  const tier = await eventService.addTier(event.id, {
    name: 'General',
    priceCents: 100_000,
    capacity,
  });
  await eventService.publish(event.id);

  return { db, repository, eventService, event, tier };
}

// Fires every booking at once. Promise.all is what makes them overlap; running
// them in a loop would test nothing.
async function fireAll(service, tierId, count = BUYERS) {
  return Promise.allSettled(
    Array.from({ length: count }, (_, i) =>
      service.book({ tierId, userId: `buyer-${i}`, quantity: 1 })),
  );
}

function countSettled(results) {
  return {
    ok: results.filter((r) => r.status === 'fulfilled').length,
    soldOut: results.filter((r) => r.status === 'rejected' && r.reason?.code === 'SOLD_OUT').length,
    other: results.filter((r) => r.status === 'rejected' && r.reason?.code !== 'SOLD_OUT'),
  };
}

describe('S08: the last ticket goes to exactly one person', () => {
  it('one success and 49 SOLD_OUT for 50 buyers and 1 seat', async () => {
    const { db, repository, tier } = await setup({ capacity: 1 });
    const service = createBookingService({
      repository,
      paymentGateway: { charge: async () => ({ ok: true, chargeId: 'x' }) },
      useDatabaseFix: true,
    });

    const results = await fireAll(service, tier.id);
    const { ok, soldOut, other } = countSettled(results);

    assert.equal(other.length, 0, `unexpected errors: ${other.map((r) => r.reason?.message).join(', ')}`);
    assert.equal(ok, 1, 'exactly one booking succeeded');
    assert.equal(soldOut, BUYERS - 1, 'everyone else was told SOLD_OUT');

    // Count bookings, not the sold column: the column can be right while the
    // bookings are wrong, which is exactly the bug this test exists to catch.
    const bookingRows = db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
    assert.equal(bookingRows, 1, 'only one booking row exists');

    const stored = await repository.getTier(tier.id);
    assert.ok(stored.sold <= stored.capacity, 'sold never exceeds capacity');
    assert.equal(stored.sold, 1);
    db.close();
  });

  it('never exceeds capacity across several seat counts', async () => {
    for (const capacity of [1, 2, 5]) {
      const { db, repository, tier } = await setup({ capacity });
      const service = createBookingService({
        repository,
        paymentGateway: { charge: async () => ({ ok: true, chargeId: 'x' }) },
        useDatabaseFix: true,
      });

      const results = await fireAll(service, tier.id, 20);
      const { ok } = countSettled(results);
      assert.equal(ok, capacity, `capacity ${capacity}: exactly ${capacity} win`);

      const bookingRows = db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
      assert.equal(bookingRows, capacity, `capacity ${capacity}: booking rows match`);
      db.close();
    }
  });
});

describe('S08: the test fails if the fix is removed', () => {
  it('oversells badly without the database fix', async () => {
    const { db, repository, tier } = await setup({ capacity: 1 });
    // The unfixed path is read-then-write. Running this inside the suite is what
    // proves the test above is actually detecting something: if this case ever
    // stops overselling, the fix is no longer load-bearing.
    const racy = createBookingService({
      repository,
      paymentGateway: { charge: async () => ({ ok: true, chargeId: 'x' }) },
      useDatabaseFix: false,
    });

    const results = await fireAll(racy, tier.id);
    const { ok } = countSettled(results);

    assert.ok(ok > 1, `expected the unfixed path to oversell, got ${ok} success(es)`);

    const bookingRows = db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
    assert.ok(bookingRows > 1, 'the unfixed path writes more than one booking');
    db.close();
  });

  it('the atomic reserve is what makes the difference', async () => {
    // The same repository, the same data. Only useDatabaseFix differs.
    const fixed = await setup({ capacity: 1 });
    const atomicService = createBookingService({
      repository: fixed.repository,
      paymentGateway: { charge: async () => ({ ok: true, chargeId: 'x' }) },
      useDatabaseFix: true,
    });
    const atomic = countSettled(await fireAll(atomicService, fixed.tier.id)).ok;
    fixed.db.close();

    const broken = await setup({ capacity: 1 });
    const racyService = createBookingService({
      repository: broken.repository,
      paymentGateway: { charge: async () => ({ ok: true, chargeId: 'x' }) },
      useDatabaseFix: false,
    });
    const racy = countSettled(await fireAll(racyService, broken.tier.id)).ok;
    broken.db.close();

    assert.equal(atomic, 1);
    assert.ok(racy > 1);
  });
});

describe('S08: reserveSeats is a single conditional write', () => {
  it('reports whether this caller won the seat', async () => {
    const { db, repository, tier } = await setup({ capacity: 1 });

    assert.equal(await repository.reserveSeats(tier.id, 1), true, 'first caller wins');
    assert.equal(await repository.reserveSeats(tier.id, 1), false, 'second caller loses');

    const stored = await repository.getTier(tier.id);
    assert.equal(stored.sold, 1, 'sold did not go past capacity');
    db.close();
  });

  it('releases seats without letting sold go negative', async () => {
    const { db, repository, tier } = await setup({ capacity: 2 });

    await repository.reserveSeats(tier.id, 2);
    await repository.releaseSeats(tier.id, 2);
    assert.equal((await repository.getTier(tier.id)).sold, 0);

    // Releasing more than was taken must not push sold below zero.
    await repository.releaseSeats(tier.id, 5);
    assert.equal((await repository.getTier(tier.id)).sold, 0, 'sold stayed at zero');
    db.close();
  });
});

describe('Build 5: data survives a restart', () => {
  it('reads back what was written after reopening the file', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');

    const dir = await mkdtemp(path.join(tmpdir(), 'ticketing-'));
    const file = path.join(dir, 'test.db');

    try {
      // First "server run": create and book.
      const db1 = openDatabase(file);
      db1.prepare('INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)')
        .run('org', 'Org', 'org@example.test', 'organizer');
      const repo1 = createSqliteRepository(db1);
      const es1 = createEventService({ repository: repo1 });
      const event = await es1.createEvent({
        title: 'Persisted Show',
        city: 'Lagos',
        startsAt: '2026-12-20T19:00:00.000Z',
        organizerId: 'org',
      });
      const tier = await es1.addTier(event.id, { name: 'G', priceCents: 100, capacity: 5 });
      await es1.publish(event.id);
      const bs1 = createBookingService({
        repository: repo1,
        paymentGateway: { charge: async () => ({ ok: true, chargeId: 'x' }) },
      });
      const booking = await bs1.book({ tierId: tier.id, userId: 'ada', quantity: 2 });
      db1.close();

      // Second "server run": the data must still be there.
      const db2 = openDatabase(file);
      const repo2 = createSqliteRepository(db2);
      const reloaded = await repo2.getBookingByReference(booking.reference);
      assert.ok(reloaded, 'the booking survived the restart');
      assert.equal(reloaded.quantity, 2);
      assert.equal((await repo2.getTier(tier.id)).sold, 2, 'the seat count survived');
      db2.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
