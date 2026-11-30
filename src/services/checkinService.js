// Check-in at the door.
//
// The rule that matters most is the last one: two staff scanning the same ticket
// at the same moment must admit exactly one. That is done with a single
// conditional UPDATE — the compare-and-set from Build 8, applied here to
// `status = 'paid'`. A read-then-write would let both scanners see "paid" and
// both admit.
//
// The other rules (forged, wrong event, cancelled) are checks, not races, so they
// can be ordinary code.

import { DomainError } from '../domain/errors.js';
import { createSystemClock } from '../lib/clock.js';
import { verifyTicket } from '../lib/ticketToken.js';

export function createCheckinService({ repository, ticketSecret, clock = createSystemClock() }) {
  async function scan({ code, staffId, eventId = null }) {
    if (typeof staffId !== 'string' || staffId === '') {
      throw new DomainError('VALIDATION', 'staffId is required');
    }

    // 1. Is this a code we signed? A forged or edited one stops here, before any
    //    database work.
    let claims;
    try {
      claims = verifyTicket(code, { secret: ticketSecret });
    } catch {
      throw new DomainError('INVALID', 'That ticket code is not valid');
    }

    // 2. Does the booking exist?
    const booking = await repository.getBookingByReference(claims.reference);
    if (!booking) {
      // A correctly signed code for a booking that is not here. That means data
      // was lost somewhere, not that the attendee forged anything, but the door
      // answer is still no.
      throw new DomainError('INVALID', 'That ticket code is not valid');
    }

    // 3. Was it refunded or cancelled?
    if (booking.status === 'cancelled' || booking.status === 'refunded') {
      throw new DomainError('INVALID', `This booking was ${booking.status}`, {
        status: booking.status,
      });
    }

    // 4. Scanned at the right event?
    if (eventId && booking.eventId !== eventId) {
      throw new DomainError('WRONG_EVENT', 'That ticket is for a different event');
    }

    // 5. Already used? Reported with the time, so staff can see this is a repeat
    //    rather than a fake.
    if (booking.status === 'checked_in') {
      throw new DomainError('DUPLICATE', 'This ticket has already been used', {
        checkedInAt: booking.checkedInAt ?? null,
      });
    }

    // 6. The claim. ONE statement, conditional on still being paid.
    const moved = await repository.transitionBooking(booking.id, {
      fromStatus: 'paid',
      toStatus: 'checked_in',
      checkedInAt: clock.nowIso(),
      checkedInBy: staffId,
    });

    if (!moved) {
      // Another scanner got there first, between the check above and this write.
      // Re-read so the message can show when it was actually used.
      const current = await repository.getBookingByReference(claims.reference);
      if (current?.status === 'checked_in') {
        throw new DomainError('DUPLICATE', 'This ticket has already been used', {
          checkedInAt: current.checkedInAt ?? null,
        });
      }
      // Anything else means the booking changed under us in a way we do not
      // understand; refuse rather than admit.
      throw new DomainError('INVALID', 'That ticket can no longer be used', {
        status: current?.status ?? 'unknown',
      });
    }

    return {
      reference: moved.reference,
      eventId: moved.eventId,
      quantity: moved.quantity,
      checkedInAt: moved.checkedInAt,
    };
  }

  return { scan };
}
