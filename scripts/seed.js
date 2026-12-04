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
  {
    title: 'Calabar Carnival Warm-Up',
    city: 'Calabar',
    venue: 'Millennium Park',
    startsAt: '2026-12-18T16:00:00.000Z',
    tiers: [
      { name: 'Standing', priceCents: 200_000, capacity: 300 },
      { name: 'Covered seating', priceCents: 600_000, capacity: 80 },
      { name: 'Bandstand table', priceCents: 2_000_000, capacity: 12 },
    ],
  },
  {
    title: 'Ibadan Poetry Evening',
    city: 'Ibadan',
    venue: 'Kuti Hall',
    startsAt: '2026-12-20T18:30:00.000Z',
    tiers: [
      { name: 'General', priceCents: 150_000, capacity: 120 },
      { name: 'Front three rows', priceCents: 400_000, capacity: 24 },
    ],
  },
  {
    // Free admission: the price sort and the "From Free" label both depend on a
    // zero-price tier existing.
    title: 'Uyo Open Mic Night',
    city: 'Uyo',
    venue: 'Ibom Tropicana',
    startsAt: '2026-12-22T19:00:00.000Z',
    tiers: [
      { name: 'Free entry', priceCents: 0, capacity: 150 },
    ],
  },
  {
    title: 'Kano Durbar Viewing Party',
    city: 'Kano',
    venue: 'Emir\'s Palace Viewing Ground',
    startsAt: '2026-12-27T14:00:00.000Z',
    tiers: [
      { name: 'General', priceCents: 100_000, capacity: 400 },
      { name: 'Family (4 seats)', priceCents: 350_000, capacity: 40 },
    ],
  },
  {
    title: 'Lagos Island Sunset Jazz',
    city: 'Lagos Island',
    venue: 'Freedom Park',
    startsAt: '2027-01-08T17:30:00.000Z',
    tiers: [
      { name: 'General', priceCents: 450_000, capacity: 180 },
      { name: 'Balcony', priceCents: 1_200_000, capacity: 30 },
    ],
  },
  {
    title: 'Warri Music Festival',
    city: 'Warri',
    venue: 'Effurun Stadium Gate',
    startsAt: '2027-01-16T15:00:00.000Z',
    tiers: [
      { name: 'Day pass', priceCents: 800_000, capacity: 500 },
      { name: 'Weekend pass', priceCents: 1_400_000, capacity: 200 },
      { name: 'Backstage', priceCents: 3_500_000, capacity: 25 },
    ],
  },
  {
    title: 'Abuja Startup Demo Day',
    city: 'Abuja',
    venue: 'NITDA Auditorium',
    startsAt: '2027-01-23T10:00:00.000Z',
    tiers: [
      { name: 'General', priceCents: 300_000, capacity: 250 },
      { name: 'Founder pass', priceCents: 1_000_000, capacity: 60 },
    ],
  },
  {
    title: 'Aba Made Trade Fair',
    city: 'Aba',
    venue: 'Ariaria Market Square',
    startsAt: '2027-02-04T09:00:00.000Z',
    tiers: [
      { name: 'Day entry', priceCents: 50_000, capacity: 1000 },
      { name: 'Trade buyer pass', priceCents: 500_000, capacity: 100 },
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
