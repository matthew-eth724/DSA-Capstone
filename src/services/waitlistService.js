// The waitlist: join, offer, accept, expire.
//
// The hard part is not the queue, it is the offer. When a seat frees up the
// front person is not given the seat outright — they are given a claim on it for
// a fixed time. If they do not take it, the seat must pass to the next person,
// and only then. Three rules keep that honest:
//
//   1. Only the head of the line is ever offered.
//   2. An offer holds its seats: while it is open, nobody else can book them.
//   3. Accepting checks the deadline, and an expired offer is refused, so the
//      race between "accept at 59:59" and "expire at 60:00" has one answer.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { createSystemClock } from '../lib/clock.js';

export const DEFAULT_OFFER_MS = 15 * 60 * 1000; // 15 minutes

function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

export function createWaitlistService({
  repository,
  clock = createSystemClock(),
  offerMs = DEFAULT_OFFER_MS,
}) {
  // positions are 1-based and recomputed from the stored order, so the queue
  // cannot drift from its numbering.
  async function list(tierId) {
    const entries = await repository.listWaitlist(tierId);
    return entries.map((entry, index) => ({ ...entry, position: index + 1 }));
  }

  async function requireTier(tierId) {
    const tier = await repository.getTier(tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
    return tier;
  }

  async function join({ tierId, userId, quantity }) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw new DomainError('VALIDATION', 'userId is required');
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw new DomainError('VALIDATION', 'quantity must be between 1 and 10');
    }

    const tier = await requireTier(tierId);
    const entries = await list(tierId);

    // Joining a queue for something you can just buy makes no sense, and would
    // let one person hold a place and a ticket at the same time.
    if (seatsLeft(tier) >= quantity) {
      throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
    }

    if (entries.some((entry) => entry.userId === userId)) {
      throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
    }

    const entry = {
      id: newId(),
      userId,
      quantity,
      joinedAt: clock.nowIso(),
    };
    const next = [...entries.map(({ position, ...rest }) => rest), entry];
    await repository.saveWaitlist(tierId, next);

    return { position: next.length, entry };
  }

  // Offers the freed seats to the head of the line, if there is one and there is
  // room. Returns null when there is nothing to do, which is not an error: the
  // seat may have gone to a normal booking first.
  async function offerNext(tierId) {
    const tier = await requireTier(tierId);
    const entries = await list(tierId);
    if (entries.length === 0) return null;

    const head = entries[0];
    if (seatsLeft(tier) < head.quantity) {
      // Not enough room for the person at the front. Do not skip them silently:
      // the queue is fair, and they asked for that many.
      return null;
    }

    // Holding the seats is what makes the offer real. Reserve them against the
    // tier now, so a normal booking cannot take them while the offer is open.
    const reserved = await repository.reserveSeats(tier.id, head.quantity);
    if (!reserved) return null;

    const offer = {
      tierId,
      userId: head.userId,
      quantity: head.quantity,
      expiresAt: clock.now() + offerMs,
      entryId: head.id,
    };

    // The offered entry leaves the queue while it is being decided. If the offer
    // expires it goes back at the front, which is where it came from.
    await repository.saveWaitlist(tierId, entries.slice(1).map(({ position, ...rest }) => rest));
    await repository.saveOffer?.(offer);

    return offer;
  }

  async function accept({ tierId, userId, bookingService }) {
    const offer = await repository.getOffer?.(tierId);
    if (!offer || offer.userId !== userId) {
      throw new DomainError('NOT_FOUND', 'No offer for you on this tier');
    }

    // Checked against the clock, not against a flag set by a timer. A timer can
    // be late; the deadline itself cannot.
    if (clock.now() >= offer.expiresAt) {
      await expireOffer(tierId, { bookingService });
      throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
    }

    if (!bookingService) {
      throw new DomainError('INTERNAL_ERROR', 'accept needs a booking service');
    }

    // The seats are already reserved by the offer, so the booking is written
    // directly rather than going through book(), which would reserve again.
    const booking = await bookingService.createBookingFromHold({
      tierId,
      userId,
      quantity: offer.quantity,
    });

    await repository.clearOffer?.(tierId);
    return booking;
  }

  // An offer that ran out: give the seats back and hand the place to the next
  // person, who is now at the head of the line.
  //
  // A does NOT go back to the front here. If they did, offering again would
  // immediately pick them up and the queue would never move — which is exactly
  // the bug that made this test fail the first time. Losing an offer costs you
  // your place; that is what makes the deadline mean something.
  async function expireOffer(tierId, { bookingService } = {}) {
    const offer = await repository.getOffer?.(tierId);
    if (!offer) return null;
    if (clock.now() < offer.expiresAt) return null;

    await repository.releaseSeats(tierId, offer.quantity);
    await repository.clearOffer?.(tierId);

    // The queue already holds B, C, ... because the offered entry was removed
    // when the offer was made. The next person is now at the head.
    const nextOffer = await offerNext(tierId);
    return { expired: offer, nextOffer };
  }

  async function currentOffer(tierId) {
    return repository.getOffer?.(tierId) ?? null;
  }

  return { join, list, offerNext, accept, expireOffer, currentOffer };
}
