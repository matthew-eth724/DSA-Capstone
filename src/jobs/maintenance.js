// Scheduled maintenance: expire unpaid holds, then offer freed seats.
//
// Run by the server on an interval; tests call runMaintenance() directly with a
// clock they control. Nothing here reads the wall clock itself.
//
// The order matters. Expire first, then offer: offering seats that are about to
// be released would mean two people holding the same seat.

import { createSystemClock, DAY_MS } from '../lib/clock.js';

export const DEFAULT_HOLD_MS = 30 * 60 * 1000; // 30 minutes

export function createMaintenance({ repository, bookingService, waitlistService, clock = createSystemClock() }) {
  async function expireUnpaidBookings({ holdMs = DEFAULT_HOLD_MS } = {}) {
    const cutoffIso = new Date(clock.now() - holdMs).toISOString();
    const stale = await repository.listExpiredPending(cutoffIso);

    const expired = [];
    const tiersTouched = new Set();

    for (const booking of stale) {
      // expireIfStale re-checks the age and uses a compare-and-set, so a booking
      // paid in the meantime is left alone and seats come back only once.
      const moved = await bookingService.expireIfStale(booking, { holdMs });
      if (moved) {
        expired.push({ reference: moved.reference, quantity: moved.quantity, tierId: moved.tierId });
        tiersTouched.add(moved.tierId);
      }
    }

    return { expired, tiersTouched: [...tiersTouched] };
  }

  async function offerFreedSeats(tierIds) {
    const offers = [];
    for (const tierId of tierIds) {
      // Only offer where nobody already has an open offer: one offer per tier.
      if (await waitlistService.currentOffer(tierId)) continue;
      const offer = await waitlistService.offerNext(tierId);
      if (offer) offers.push(offer);
    }
    return offers;
  }

  // Expire open offers that have run out, which passes the seat to the next
  // person. Done before expiring bookings, so a stale offer does not block a
  // queue behind it.
  async function expireOffers(tierIds) {
    const passed = [];
    for (const tierId of tierIds) {
      const result = await waitlistService.expireOffer(tierId, { bookingService });
      if (result) passed.push({ tierId, userId: result.expired.userId });
    }
    return passed;
  }

  async function runMaintenance({ holdMs = DEFAULT_HOLD_MS, tierIds = [] } = {}) {
    const { expired, tiersTouched } = await expireUnpaidBookings({ holdMs });

    // Offers can run out for tiers that were not touched by an expiry too, so
    // both sets are checked.
    const candidates = [...new Set([...tiersTouched, ...tierIds])];
    const offersExpired = await expireOffers(candidates);
    const offersMade = await offerFreedSeats(candidates);

    return { expired, offersExpired, offersMade, ranAt: clock.nowIso() };
  }

  return { runMaintenance, expireUnpaidBookings, offerFreedSeats, expireOffers };
}

// The server wires this to setInterval. Kept separate so tests never start a
// timer they then have to clean up.
export function startMaintenanceLoop(maintenance, { everyMs = 60_000, logger = console, tierSource } = {}) {
  let running = false;

  const tick = async () => {
    // A slow run must not overlap the next one and expire things twice.
    if (running) return;
    running = true;
    try {
      const tierIds = tierSource ? await tierSource() : [];
      await maintenance.runMaintenance({ tierIds });
    } catch (error) {
      logger.error('maintenance run failed', error);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, everyMs);
  // Do not hold the process open just for this.
  timer.unref?.();
  return { stop: () => clearInterval(timer), tick };
}

export { DAY_MS };
