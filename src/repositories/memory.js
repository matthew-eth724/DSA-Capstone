// The in-memory repository.
//
// It stores plain objects and does no interpretation: no business rule lives
// here. Services receive one of these as an argument rather than importing it,
// so Build 5 can swap in a SQLite version without touching a service.
//
// Every method is async even though the work is synchronous. That is deliberate:
// it fixes the contract now, so the SQLite repository later does not change
// every caller's shape.

import { newId, referenceCode } from '../domain/ids.js';

export function createMemoryRepository() {
  const events = new Map(); // eventId -> event
  const tiers = new Map(); // tierId -> tier
  const bookings = new Map(); // bookingId -> booking
  const bookingsByReference = new Map(); // reference -> booking
  const waitlistByTier = new Map(); // tierId -> [{ userId, quantity, joinedAt }]

  // Copies on the way in and out. Without this, a caller could hold a reference
  // and mutate stored state behind the repository's back, which would make the
  // SQLite version behave differently for reasons nobody could see.
  const clone = (value) => (value === null || value === undefined ? value : structuredClone(value));

  return {
    // --- events ---------------------------------------------------------
    async insertEvent(event) {
      events.set(event.id, clone(event));
      return clone(event);
    },

    async getEvent(eventId) {
      return clone(events.get(eventId));
    },

    async saveEvent(event) {
      if (!events.has(event.id)) return null;
      events.set(event.id, clone(event));
      return clone(event);
    },

    async listEvents() {
      return [...events.values()].map(clone);
    },

    // --- tiers ----------------------------------------------------------
    async insertTier(tier) {
      tiers.set(tier.id, clone(tier));
      return clone(tier);
    },

    async getTier(tierId) {
      return clone(tiers.get(tierId));
    },

    async saveTier(tier) {
      if (!tiers.has(tier.id)) return null;
      tiers.set(tier.id, clone(tier));
      return clone(tier);
    },

    async listTiersByEvent(eventId) {
      return [...tiers.values()].filter((t) => t.eventId === eventId).map(clone);
    },

    // --- the overselling fix, in memory ---------------------------------
    // Same contract as the SQLite version: check and write in one step, and
    // report whether THIS caller won. JavaScript is single-threaded, so the
    // whole body runs without yielding — no await, no interleaving.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) return false;
      if (tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },

    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) return;
      tier.sold = Math.max(0, tier.sold - quantity);
    },

    // --- bookings -------------------------------------------------------
    async insertBooking(booking) {
      bookings.set(booking.id, clone(booking));
      bookingsByReference.set(booking.reference, clone(booking));
      return clone(booking);
    },

    async getBooking(bookingId) {
      return clone(bookings.get(bookingId));
    },

    async getBookingByReference(reference) {
      return clone(bookingsByReference.get(reference));
    },

    async saveBooking(booking) {
      if (!bookings.has(booking.id)) return null;
      bookings.set(booking.id, clone(booking));
      bookingsByReference.set(booking.reference, clone(booking));
      return clone(booking);
    },

    async listBookingsByUser(userId) {
      return [...bookings.values()].filter((b) => b.userId === userId).map(clone);
    },

    async referenceExists(reference) {
      return bookingsByReference.has(reference);
    },

    // Generates a reference that is not already taken. Kept in the repository
    // because uniqueness is a storage guarantee, not a business rule.
    async allocateReference() {
      let reference = referenceCode();
      for (let attempt = 0; attempt < 100 && bookingsByReference.has(reference); attempt += 1) {
        reference = referenceCode();
      }
      return reference;
    },

    newId,

    // --- waitlists (used from Build 8) ----------------------------------
    async listWaitlist(tierId) {
      return clone(waitlistByTier.get(tierId) ?? []);
    },

    async saveWaitlist(tierId, entries) {
      waitlistByTier.set(tierId, clone(entries));
    },

    // Testing helper: a way to start from nothing.
    async reset() {
      events.clear();
      tiers.clear();
      bookings.clear();
      bookingsByReference.clear();
      waitlistByTier.clear();
    },
  };
}
