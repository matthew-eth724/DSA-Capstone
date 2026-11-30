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

const HOLDS_SEATS = new Set(['pending', 'paid']);

function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

export function createBookingService({ repository, paymentGateway, useDatabaseFix = true }) {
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
        createdAt: new Date().toISOString(),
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
      booking.paidAt = new Date().toISOString();
      booking.chargeId = charge.chargeId;
      return repository.saveBooking(booking);
    },

    async cancel(reference, { userId }) {
      const booking = await requireBooking(reference);

      if (userId !== undefined && booking.userId !== userId) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }

      // Build 4 only cancels unpaid bookings. Refunds and the policy that
      // decides the amount arrive in Build 8.
      if (booking.status !== 'pending') {
        throw new DomainError(
          'INVALID_STATE',
          'Only unpaid bookings can be cancelled for now',
          { status: booking.status },
        );
      }

      const tier = await repository.getTier(booking.tierId);
      if (tier && HOLDS_SEATS.has(booking.status)) {
        tier.sold -= booking.quantity;
        await repository.saveTier(tier);
      }

      booking.status = 'cancelled';
      booking.cancelledAt = new Date().toISOString();
      return repository.saveBooking(booking);
    },
  };
}
