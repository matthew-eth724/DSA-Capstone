// The only file the pages talk to for data.
//
// Pages must never call fetch themselves. When Build 7 connects the real API,
// only this file changes: every function already returns the same shape and
// rejects with the same { code, message } error.
//
// The mock keeps state in memory, so booking and cancelling behave consistently
// for as long as the page is open.

import { events as seedEvents, DECLINE_CARD } from './mockData.js';

const HOLD_MINUTES = 10;

// Deep-ish copy on the way out, so a page cannot mutate the "database".
const clone = (value) => JSON.parse(JSON.stringify(value));

// Remaining time in the hold. A real API would return this; the mock invents it.
const holds = new Map();

function apiError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function findEvent(id) {
  const event = seedEvents.find((e) => e.id === id);
  if (!event) throw apiError('NOT_FOUND', 'Event not found');
  return event;
}

function findTier(tierId) {
  for (const event of seedEvents) {
    const tier = event.tiers.find((t) => t.id === tierId);
    if (tier) return { event, tier };
  }
  throw apiError('NOT_FOUND', 'Ticket tier not found');
}

// Same filtering rules as src/domain/eventSearch.js, kept deliberately small:
// this is stand-in data access, not a second rules engine.
function matchesQuery(event, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return event.title.toLowerCase().includes(needle)
    || event.venue.toLowerCase().includes(needle);
}

function matchesCity(event, city) {
  if (!city) return true;
  return event.city.toLowerCase() === city.toLowerCase();
}

function matchesMaxPrice(event, maxPriceCents) {
  if (maxPriceCents === undefined || maxPriceCents === null) return true;
  if (event.cheapestPriceCents === null) return false;
  return event.cheapestPriceCents <= maxPriceCents;
}

const COMPARATORS = {
  date: (a, b) => new Date(a.startsAt) - new Date(b.startsAt) || a.title.localeCompare(b.title),
  price: (a, b) => (a.cheapestPriceCents ?? Infinity) - (b.cheapestPriceCents ?? Infinity)
    || a.title.localeCompare(b.title),
  availability: (a, b) => b.seatsLeft - a.seatsLeft || a.title.localeCompare(b.title),
};

export const api = {
  // GET /api/events
  async listEvents({ q, city, maxPriceCents, sortBy = 'date' } = {}) {
    const filtered = seedEvents
      .filter((event) => event.status === 'published')
      .filter((event) => matchesQuery(event, q))
      .filter((event) => matchesCity(event, city))
      .filter((event) => matchesMaxPrice(event, maxPriceCents));

    const compare = COMPARATORS[sortBy];
    if (!compare) throw apiError('VALIDATION', `Unknown sort: ${sortBy}`);
    return filtered.slice().sort(compare).map(clone);
  },

  // GET /api/events/:id
  async getEvent(id) {
    return clone(findEvent(id));
  },

  // POST /api/bookings
  async createBooking({ tierId, quantity, userId = 'demo-attendee' }) {
    const { event, tier } = findTier(tierId);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw apiError('VALIDATION', 'quantity must be between 1 and 10');
    }
    if (quantity > tier.seatsLeft) {
      const message = tier.seatsLeft === 0
        ? `${tier.name} is sold out`
        : `Only ${tier.seatsLeft} ticket(s) left in ${tier.name}`;
      throw apiError('SOLD_OUT', message);
    }

    tier.sold += quantity;
    tier.seatsLeft -= quantity;
    event.seatsLeft -= quantity;

    // A real server generates this. Here it is short and readable.
    const reference = `MOCK${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const booking = {
      id: `bk_${reference}`,
      reference,
      userId,
      tierId,
      eventId: event.id,
      quantity,
      amountCents: tier.priceCents * quantity,
      status: 'pending',
      createdAt: new Date().toISOString(),
      paidAt: null,
      cancelledAt: null,
    };

    holds.set(reference, { booking: clone(booking), deadline: Date.now() + HOLD_MINUTES * 60_000 });
    return clone(booking);
  },

  // POST /api/bookings/:reference/pay
  async pay(reference, { cardNumber } = {}) {
    const hold = holds.get(reference);
    if (!hold) throw apiError('NOT_FOUND', 'Booking not found');

    if (hold.booking.status !== 'pending') {
      throw apiError('INVALID_TRANSITION', 'This booking is already paid');
    }

    if (typeof cardNumber !== 'string' || cardNumber.trim().length < 12) {
      throw apiError('VALIDATION', 'Enter a card number');
    }

    // A declined card leaves the booking pending, so the attendee can retry.
    if (cardNumber.trim().endsWith(DECLINE_CARD.slice(-4))) {
      throw apiError('PAYMENT_DECLINED', 'The card was declined');
    }

    hold.booking.status = 'paid';
    hold.booking.paidAt = new Date().toISOString();
    return {
      reference: hold.booking.reference,
      status: hold.booking.status,
      amountCents: hold.booking.amountCents,
    };
  },

  // POST /api/bookings/:reference/cancel
  async cancel(reference) {
    const hold = holds.get(reference);
    if (!hold) throw apiError('NOT_FOUND', 'Booking not found');
    if (hold.booking.status !== 'pending') {
      throw apiError('INVALID_STATE', 'Only unpaid bookings can be cancelled');
    }

    const { event, tier } = findTier(hold.booking.tierId);
    tier.sold -= hold.booking.quantity;
    tier.seatsLeft += hold.booking.quantity;
    event.seatsLeft += hold.booking.quantity;

    hold.booking.status = 'cancelled';
    holds.delete(reference);
    return { reference, status: 'cancelled' };
  },

  // The hold deadline for the checkout countdown.
  holdDeadline(reference) {
    return holds.get(reference)?.deadline ?? null;
  },

  HOLD_MINUTES,
};

export { DECLINE_CARD };
