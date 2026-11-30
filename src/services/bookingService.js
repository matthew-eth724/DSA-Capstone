// Booking use cases: book, pay, cancel.
//
// The state machine from src/domain decides whether a move is legal; this file
// decides when to attempt a move. It does not re-implement transitions.
//
// Deliberately absent: any locking or transaction. Reproducing the last-ticket
// race is Build 5's job, so read-check-write is left in place here on purpose.
// Adding a lock now would hide the bug the course wants demonstrated.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { assertTransition, canTransition } from '../domain/bookingStateMachine.js';
import { requireQuantity } from '../domain/validation.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { createSystemClock } from '../lib/clock.js';

const HOLDS_SEATS = new Set(['pending', 'paid']);

function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

export function createBookingService({
  repository,
  paymentGateway,
  useDatabaseFix = true,
  clock = createSystemClock(),
  onSeatsFreed = null,
}) {
  async function requireBooking(reference) {
    const booking = await repository.getBookingByReference(reference);
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    return booking;
  }

  return {
    async book({ tierId, userId, quantity }) {
      if (typeof userId !== 'string' || userId.trim() === '') {
        throw new DomainError('VALIDATION', 'userId is required');
      }
      requireQuantity(quantity);

      const tier = await repository.getTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');

      const event = await repository.getEvent(tier.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      if (event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'Tickets for this event are not on sale');
      }

      // --- the last-ticket problem -------------------------------------
      // Two paths, chosen by useDatabaseFix. The default is the fixed one; the
      // unfixed path exists so the demo and the test can prove the fix matters.
      if (useDatabaseFix) {
        // ONE statement reserves the seat. SQLite applies it atomically, so two
        // callers cannot both be told they won. The changed-row count is the
        // answer to "was I the one?"
        const reserved = typeof repository.reserveSeats === 'function'
          ? await repository.reserveSeats(tier.id, quantity)
          : false;
        if (!reserved) {
          const current = await repository.getTier(tier.id);
          const left = current ? seatsLeft(current) : 0;
          const message = left <= 0
            ? `${tier.name} is sold out`
            : `Only ${left} ticket(s) left in ${tier.name}`;
          throw new DomainError('SOLD_OUT', message, { seatsLeft: left });
        }
      } else {
        // Read, then check, then write. Deliberately racy: Build 5 Prompt 1 needs
        // to demonstrate the bug, so this path must not be quietly made safe.
        const left = seatsLeft(tier);
        if (left < quantity) {
          const message = left === 0
            ? `${tier.name} is sold out`
            : `Only ${left} ticket(s) left in ${tier.name}`;
          throw new DomainError('SOLD_OUT', message, { seatsLeft: left });
        }

        tier.sold += quantity;
        await repository.saveTier(tier);
      }

      const booking = {
        id: newId(),
        reference: await repository.allocateReference(),
        userId,
        tierId: tier.id,
        eventId: event.id,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        // From the clock, not the wall clock: the expiry job is only testable
        // if a test can decide when a booking was made.
        createdAt: clock.nowIso(),
        paidAt: null,
        cancelledAt: null,
      };

      return repository.insertBooking(booking);
    },

    async getBooking(reference) {
      return requireBooking(reference);
    },

    async listForUser(userId) {
      return repository.listBookingsByUser(userId);
    },

    async pay(reference, { userId, cardNumber }) {
      const booking = await requireBooking(reference);

      // Only the person who made the booking may pay for it. Everyone else is
      // told the booking does not exist, so a stranger cannot probe references.
      if (booking.userId !== userId) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }

      // A cancelled booking cannot be paid for. The state machine owns that rule.
      if (!canTransition(booking.status, 'paid')) {
        // Distinguish "already paid" so the caller is not told to try again.
        if (booking.status === 'paid') {
          throw new DomainError('INVALID_TRANSITION', 'This booking is already paid');
        }
        assertTransition(booking.status, 'paid'); // throws INVALID_TRANSITION
      }

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        cardNumber,
      });

      if (!charge.ok) {
        // A declined card leaves the booking exactly as it was, so the attendee
        // can try again. Nothing is written.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined', { reason: charge.reason });
      }

      booking.status = 'paid';
      booking.paidAt = clock.nowIso();
      booking.chargeId = charge.chargeId;
      return repository.saveBooking(booking);
    },

    // Used by a waitlist offer being accepted. The seats were already reserved
    // when the offer was made, so this writes the booking WITHOUT reserving
    // again — doing both would take the seats twice.
    async createBookingFromHold({ tierId, userId, quantity }) {
      const tier = await repository.getTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.getEvent(tier.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');

      const booking = {
        id: newId(),
        reference: await repository.allocateReference(),
        userId,
        tierId: tier.id,
        eventId: event.id,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: clock.nowIso(),
        paidAt: null,
        cancelledAt: null,
        refundedCents: null,
      };
      return repository.insertBooking(booking);
    },

    // What the refund WOULD be, without doing it. The website shows this before
    // the attendee confirms, and the cancel below recomputes it — the preview is
    // never trusted as the amount.
    async previewRefund(reference, { userId }) {
      const booking = await requireBooking(reference);
      if (userId !== undefined && booking.userId !== userId) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }
      if (!HOLDS_SEATS.has(booking.status)) {
        throw new DomainError('INVALID_STATE', `A ${booking.status} booking cannot be cancelled`);
      }

      const paid = booking.status === 'paid';
      if (!paid) {
        return { refundable: false, percentage: 0, refundCents: 0, keptCents: 0, amountCents: booking.amountCents };
      }

      const event = await repository.getEvent(booking.eventId);
      const policy = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: clock.now(),
      });
      return { refundable: true, amountCents: booking.amountCents, ...policy };
    },

    async cancel(reference, { userId } = {}) {
      const booking = await requireBooking(reference);

      if (userId !== undefined && booking.userId !== userId) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }

      // Already gone? Say so rather than releasing seats a second time.
      if (!HOLDS_SEATS.has(booking.status)) {
        throw new DomainError(
          'INVALID_STATE',
          `This booking is already ${booking.status}`,
          { status: booking.status },
        );
      }

      const paid = booking.status === 'paid';

      let refundCents = null;
      if (paid) {
        const event = await repository.getEvent(booking.eventId);
        const policy = calculateRefund({
          amountCents: booking.amountCents,
          startsAt: event.startsAt,
          now: clock.now(),
        });
        refundCents = policy.refundCents;
      }

      // Compare-and-set: this only moves the booking if it is STILL in the status
      // we read. Two simultaneous cancels both read "paid", but only one UPDATE
      // matches, so only one caller reaches the seat release below. Without this,
      // a double cancel would give the seats back twice and the tier would
      // oversell in the other direction.
      const moved = await repository.transitionBooking(booking.id, {
        fromStatus: booking.status,
        toStatus: paid ? 'refunded' : 'cancelled',
        cancelledAt: clock.nowIso(),
        refundedCents: refundCents,
      });

      if (!moved) {
        // Somebody else won the race. The seats are theirs to release, not ours.
        throw new DomainError('INVALID_STATE', 'This booking was already cancelled');
      }

      if (paid && refundCents > 0 && typeof paymentGateway.refund === 'function') {
        await paymentGateway.refund({
          amountCents: refundCents,
          chargeId: booking.chargeId,
        });
      }

      // Reached by exactly one caller per booking, because of the guard above.
      await repository.releaseSeats(booking.tierId, booking.quantity);

      // A freed seat may belong to someone on the waitlist.
      if (onSeatsFreed) {
        await onSeatsFreed(booking.tierId).catch(() => {});
      }

      return repository.getBookingByReference(reference);
    },

    // S10: an unpaid booking past its hold is cancelled and its seats released.
    // Written as a compare-and-set for the same reason as cancel: the job and an
    // attending cancel can both fire, and the seats must come back once.
    async expireIfStale(booking, { holdMs }) {
      const createdAtMs = Date.parse(booking.createdAt);
      if (Number.isNaN(createdAtMs)) return null;
      if (clock.now() - createdAtMs < holdMs) return null;

      const moved = await repository.transitionBooking(booking.id, {
        fromStatus: 'pending',
        toStatus: 'cancelled',
        cancelledAt: clock.nowIso(),
      });
      if (!moved) return null;

      await repository.releaseSeats(moved.tierId, moved.quantity);
      return moved;
    },
  };


}
