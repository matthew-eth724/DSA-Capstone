// Fill the database once, so the server has something to serve.
//
// Run with: npm run seed
// Safe to run twice: it clears first, so it always ends at the same state.

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { loadConfig } from '../src/config.js';

const EVENTS = [
  {
    title: 'Lagos Tech Meetup',
    city: 'Lagos Mainland',
    venue: 'Yaba Hub',
    startsAt: '2026-12-05T17:00:00.000Z',
    tiers: [
      { name: 'General', priceCents: 500_000, capacity: 100 },
      { name: 'Front row', priceCents: 1_500_000, capacity: 10 },
      // One seat left, so the quantity picker can be checked against it.
      { name: 'Student', priceCents: 250_000, capacity: 20 },
    ],
  },
  {
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Transcorp Hilton',
    startsAt: '2026-12-06T19:00:00.000Z',
    tiers: [
      { name: 'General', priceCents: 750_000, capacity: 200 },
    ],
  },
  {
    title: 'Port Harcourt Comedy Club',
    city: 'Port Harcourt',
    venue: 'Pleasure Park',
    startsAt: '2026-12-12T20:00:00.000Z',
    tiers: [
      { name: 'General', priceCents: 300_000, capacity: 50 },
    ],
  },
];

const SEED_ORGANIZER = 'seed-organizer';

export async function seed(db) {
  const repository = createSqliteRepository(db);
  await repository.reset();

  // Bookings have a FOREIGN KEY on users, so an organizer row must exist before
  // any event can reference it.
  db.prepare('INSERT OR IGNORE INTO users (id, name, email, role) VALUES (?, ?, ?, ?)')
    .run(SEED_ORGANIZER, 'Seed Organizer', 'seed@example.test', 'organizer');

  const eventService = createEventService({ repository });
  const bookingService = createBookingService({
    repository,
    paymentGateway: { charge: async () => ({ ok: true, chargeId: 'seed' }) },
  });

  for (const spec of EVENTS) {
    const event = await eventService.createEvent({
      title: spec.title,
      city: spec.city,
      venue: spec.venue,
      startsAt: spec.startsAt,
      organizerId: SEED_ORGANIZER,
    });
    for (const tier of spec.tiers) {
      await eventService.addTier(event.id, tier);
    }
    await eventService.publish(event.id);
  }

  await bookingService.book({
    tierId: (await eventService.search({ q: 'Jazz' }))[0].tiers[0].id,
    userId: 'seed-attendee',
    quantity: 2,
  });

  // Fill the Jazz VIP tier completely, so the browse page has a real
  // sold-out tier to render. Done through the repository so it is one write.
  const jazzEvent = (await eventService.search({ q: 'Jazz' }))[0];
  const vip = await eventService.addTier(jazzEvent.id, {
    name: 'VIP table', priceCents: 2_500_000, capacity: 8,
  });
  const vipTier = await repository.getTier(vip.id);
  vipTier.sold = vipTier.capacity;
  await repository.saveTier(vipTier);

  // And leave exactly one student seat at the meetup.
  const meetup = (await eventService.search({ q: 'Meetup' }))[0];
  const student = meetup.tiers.find((tier) => tier.name === 'Student');
  const studentTier = await repository.getTier(student.id);
  studentTier.sold = studentTier.capacity - 1;
  await repository.saveTier(studentTier);

  return EVENTS.length;
}

// Only seed when run directly, so importing this from a test does not touch data.
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  const config = loadConfig();
  // Create the folder if it does not exist, the same way the server does.
  // Without this, seeding to a new location fails with "unable to open database".
  const { mkdirSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  if (config.databaseFile !== ':memory:') mkdirSync(dirname(config.databaseFile), { recursive: true });

  const db = openDatabase(config.databaseFile);
  const count = await seed(db);
  console.log(`Seeded ${count} published events into ${config.databaseFile}`);
  db.close();
}
