// Fake data, shaped exactly like the real API responses in docs/api-examples.md.
//
// Build 7 replaces api.js's internals with fetch calls. Because the shapes match,
// the pages will not change. That is the point of this file: the only thing that
// is fake is where the data comes from.

// Times are relative to "now" so the demo never shows events in the past.
const now = Date.now();
const inDays = (days, hour = 19) => {
  const date = new Date(now + days * 24 * 60 * 60 * 1000);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};

export const events = [
  {
    id: 'evt_lagos_tech',
    organizerId: 'org_seed',
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Yaba Hub',
    startsAt: inDays(5, 17),
    status: 'published',
    tierCount: 3,
    cheapestPriceCents: 500_000,
    seatsLeft: 111,
    tiers: [
      { id: 'tier_lt_general', name: 'General', priceCents: 500_000, capacity: 100, sold: 0, seatsLeft: 100 },
      { id: 'tier_lt_front', name: 'Front row', priceCents: 1_500_000, capacity: 10, sold: 0, seatsLeft: 10 },
      { id: 'tier_lt_student', name: 'Student', priceCents: 250_000, capacity: 20, sold: 19, seatsLeft: 1 },
    ],
  },
  {
    id: 'evt_abuja_jazz',
    organizerId: 'org_seed',
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Transcorp Hilton',
    startsAt: inDays(6, 20),
    status: 'published',
    tierCount: 2,
    cheapestPriceCents: 750_000,
    seatsLeft: 200,
    tiers: [
      { id: 'tier_aj_general', name: 'General', priceCents: 750_000, capacity: 200, sold: 0, seatsLeft: 200 },
      { id: 'tier_aj_vip', name: 'VIP table', priceCents: 2_500_000, capacity: 8, sold: 8, seatsLeft: 0 },
    ],
  },
  {
    id: 'evt_ph_comedy',
    organizerId: 'org_seed',
    title: 'Port Harcourt Comedy Club',
    city: 'Port Harcourt',
    venue: 'Pleasure Park',
    startsAt: inDays(12, 20),
    status: 'published',
    tierCount: 1,
    cheapestPriceCents: 300_000,
    seatsLeft: 50,
    tiers: [
      { id: 'tier_ph_general', name: 'General', priceCents: 300_000, capacity: 50, sold: 0, seatsLeft: 50 },
    ],
  },
  {
    id: 'evt_kano_craft',
    organizerId: 'org_seed',
    title: 'Kano Craft Fair',
    city: 'Kano',
    venue: 'Emir\'s Palace Grounds',
    startsAt: inDays(19, 10),
    status: 'published',
    tierCount: 1,
    cheapestPriceCents: 0,
    seatsLeft: 0,
    tiers: [
      { id: 'tier_kc_free', name: 'Free entry', priceCents: 0, capacity: 300, sold: 300, seatsLeft: 0 },
    ],
  },
];

// A card number that declines, so the error path can be demonstrated.
export const DECLINE_CARD = '4000000000000002';
