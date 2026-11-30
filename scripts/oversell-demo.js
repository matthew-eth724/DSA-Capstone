// The last-ticket problem, on purpose.
//
// Run with: npm run oversell
//
// Creates an event with exactly 1 seat left, then fires 50 bookings at the same
// moment with Promise.all. Afterwards it counts BOOKINGS, not just tier.sold —
// the two can disagree, and that disagreement is the whole bug.
//
// BUILD 5 PROMPT 1: this script is expected to show MORE THAN ONE success. It is
// run before the fix, to prove the problem exists.

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';

const CAPACITY = 1;
const BUYERS = 50;

export async function runOversellDemo({
  useDatabaseFix,
  buyers = BUYERS,
  capacity = CAPACITY,
} = {}) {
  // Each run gets its own in-memory database, so runs cannot affect each other.
  const db = openDatabase(':memory:');
  const repository = createSqliteRepository(db);

  db.prepare('INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)')
    .run('demo-organizer', 'Demo Organizer', 'demo@example.test', 'organizer');

  const eventService = createEventService({ repository });
  const bookingService = createBookingService({
    repository,
    paymentGateway: { charge: async () => ({ ok: true, chargeId: 'demo' }) },
    useDatabaseFix,
  });

  const event = await eventService.createEvent({
    title: 'Last Seat Show',
    city: 'Lagos',
    venue: 'One Seat Hall',
    startsAt: '2026-12-20T19:00:00.000Z',
    organizerId: 'demo-organizer',
  });
  const tier = await eventService.addTier(event.id, {
    name: 'General',
    priceCents: 100_000,
    capacity,
  });
  await eventService.publish(event.id);

  // Everyone at once. Promise.all is what makes them overlap.
  const results = await Promise.allSettled(
    Array.from({ length: buyers }, (_, i) =>
      bookingService.book({ tierId: tier.id, userId: `buyer-${i}`, quantity: 1 })),
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const soldOut = results.filter((r) => r.status === 'rejected' && r.reason?.code === 'SOLD_OUT').length;
  const otherErrors = results.filter(
    (r) => r.status === 'rejected' && r.reason?.code !== 'SOLD_OUT',
  );

  // The honest count is the number of booking rows, not the seat counter.
  const bookingRows = db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
  const stored = db.prepare('SELECT sold, capacity FROM ticket_tiers WHERE id = ?').get(tier.id);

  db.close();

  return {
    buyers,
    capacity,
    succeeded,
    soldOut,
    otherErrors: otherErrors.map((r) => r.reason?.code ?? r.reason?.message),
    bookingRows,
    soldColumn: stored.sold,
    storedCapacity: stored.capacity,
  };
}

function describe(label, r) {
  const oversold = r.bookingRows > r.capacity;
  console.log(`\n${label}`);
  console.log(`  ${r.buyers} buyers, ${r.capacity} seat(s)`);
  console.log(`  bookings that succeeded: ${r.succeeded}`);
  console.log(`  rejected with SOLD_OUT:  ${r.soldOut}`);
  if (r.otherErrors.length > 0) console.log(`  other errors:            ${r.otherErrors.join(', ')}`);
  console.log(`  booking rows in database: ${r.bookingRows}`);
  console.log(`  ticket_tiers.sold column: ${r.soldColumn} of ${r.storedCapacity}`);
  console.log(oversold
    ? `  OVERSOLD: ${r.bookingRows} bookings for ${r.capacity} seat(s)`
    : '  OK: exactly one booking holds the seat');
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  const before = await runOversellDemo({ useDatabaseFix: false });
  describe('BEFORE the fix (read, then write)', before);

  const after = await runOversellDemo({ useDatabaseFix: true });
  describe('AFTER the fix (one atomic UPDATE)', after);
}
