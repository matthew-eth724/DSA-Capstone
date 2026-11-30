// API routes. This layer parses, delegates and picks a status.
//
// No business rules live here. Also no role rules that are not a single call to
// a guard: if you have to think about who may do what while reading a handler,
// the check belongs in the service or in guards.js.

import { DomainError } from '../domain/errors.js';
import { get, post } from '../http/router.js';
import { sendJson } from '../http/app.js';
import { assertEventOwner } from '../http/guards.js';

// Query strings arrive as text. Parsing them is a transport concern, so it
// happens here; what a filter means stays in the domain.
function parseQuery(query) {
  const criteria = {};
  if (query.q !== undefined) criteria.q = query.q;
  if (query.city !== undefined) criteria.city = query.city;
  if (query.from !== undefined) criteria.from = query.from;
  if (query.to !== undefined) criteria.to = query.to;
  if (query.onlyAvailable !== undefined) {
    criteria.onlyAvailable = query.onlyAvailable === 'true' || query.onlyAvailable === '1';
  }
  if (query.maxPriceCents !== undefined) {
    const raw = String(query.maxPriceCents).trim();
    if (!/^\d+$/.test(raw)) {
      throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number');
    }
    criteria.maxPriceCents = Number(raw);
  }

  return { criteria, sortBy: query.sortBy ?? 'date' };
}

export function registerApiRoutes({ eventService, bookingService, waitlistService, guards, ticketCodeFor }) {
  // A paid booking carries a signed ticket code, so the page can draw the QR
  // without asking for it separately. Only paid and checked-in bookings get one:
  // an unpaid hold is not a ticket, and a cancelled one must never be scannable.
  function addTicketCode(booking) {
    const usable = booking.status === 'paid' || booking.status === 'checked_in';
    return {
      ...booking,
      ticketCode: usable && ticketCodeFor ? ticketCodeFor(booking) : null,
    };
  }

  return (router) => {
    // --- events ---------------------------------------------------------
    // Only an organizer may create an event. An attendee's token is valid, but
    // the role is wrong, so this is FORBIDDEN, not UNAUTHENTICATED.
    post(router, '/api/events', async (req, res) => {
      const claims = guards.requireRole(req, 'organizer');
      const event = await eventService.createEvent({
        ...req.body,
        organizerId: claims.sub,
      });
      sendJson(res, 201, event);
    });

    post(router, '/api/events/:id/tiers', async (req, res) => {
      const claims = guards.requireRole(req, 'organizer');
      const event = await eventService.getRawEvent(req.params.id);
      assertEventOwner(claims, event);
      const tier = await eventService.addTier(req.params.id, req.body ?? {});
      sendJson(res, 201, tier);
    });

    post(router, '/api/events/:id/publish', async (req, res) => {
      const claims = guards.requireRole(req, 'organizer');
      const event = await eventService.getRawEvent(req.params.id);
      assertEventOwner(claims, event);
      sendJson(res, 200, await eventService.publish(req.params.id));
    });

    post(router, '/api/events/:id/unpublish', async (req, res) => {
      const claims = guards.requireRole(req, 'organizer');
      const event = await eventService.getRawEvent(req.params.id);
      assertEventOwner(claims, event);
      sendJson(res, 200, await eventService.unpublish(req.params.id));
    });

    // The public list: no token needed, drafts excluded.
    get(router, '/api/events', async (req, res) => {
      const { criteria, sortBy } = parseQuery(req.query ?? {});
      const events = await eventService.search(criteria, sortBy);
      sendJson(res, 200, { events });
    });

    // An organizer sees their own drafts in their own list. Any other caller
    // gets the public view, so a draft never leaks.
    get(router, '/api/events/mine', async (req, res) => {
      const claims = guards.requireRole(req, 'organizer');
      const events = await eventService.listForOrganizer(claims.sub);
      sendJson(res, 200, { events });
    });

    get(router, '/api/events/:id', async (req, res) => {
      const event = await eventService.getEvent(req.params.id);
      const claims = guards.optionalUser(req);
      // A draft is visible to its owner and to nobody else.
      if (event.status !== 'published' && event.organizerId !== claims?.sub) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }
      sendJson(res, 200, event);
    });

    // --- bookings -------------------------------------------------------
    post(router, '/api/bookings', async (req, res) => {
      const claims = guards.requireUser(req);
      const booking = await bookingService.book({
        tierId: req.body?.tierId,
        quantity: req.body?.quantity,
        userId: claims.sub,
      });
      sendJson(res, 201, booking);
    });

    // Only your own bookings. Someone else's is NOT_FOUND, not FORBIDDEN.
    get(router, '/api/bookings', async (req, res) => {
      const claims = guards.requireUser(req);
      const bookings = await bookingService.listForUser(claims.sub);
      sendJson(res, 200, { bookings: bookings.map(addTicketCode) });
    });

    get(router, '/api/bookings/:reference', async (req, res) => {
      const claims = guards.requireUser(req);
      const booking = await bookingService.getBooking(req.params.reference);
      if (booking.userId !== claims.sub) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }
      sendJson(res, 200, addTicketCode(booking));
    });

    post(router, '/api/bookings/:reference/pay', async (req, res) => {
      const claims = guards.requireUser(req);
      const booking = await bookingService.pay(req.params.reference, {
        userId: claims.sub,
        cardNumber: req.body?.cardNumber,
      });
      sendJson(res, 200, {
        reference: booking.reference,
        status: booking.status,
        amountCents: booking.amountCents,
      });
    });

    post(router, '/api/bookings/:reference/cancel', async (req, res) => {
      const claims = guards.requireUser(req);
      const booking = await bookingService.cancel(req.params.reference, { userId: claims.sub });
      sendJson(res, 200, { reference: booking.reference, status: booking.status });
    });

    // --- waitlist (Build 8) ---------------------------------------------
    post(router, '/api/waitlist', async (req, res) => {
      const claims = guards.requireUser(req);
      const result = await waitlistService.join({
        tierId: req.body?.tierId,
        userId: claims.sub,
        quantity: req.body?.quantity ?? 1,
      });
      sendJson(res, 201, result);
    });

    get(router, '/api/tiers/:id/waitlist', async (req, res) => {
      const claims = guards.requireUser(req);
      const entries = await waitlistService.list(req.params.id);
      const offer = await waitlistService.currentOffer(req.params.id);
      // How many are waiting is public to the queue. WHO is waiting is not, and
      // an offer is only shown to the person it belongs to — otherwise the page
      // would offer an Accept button that cannot work, and leak that someone
      // else's seat is on the table.
      const mine = offer && offer.userId === claims.sub;
      sendJson(res, 200, {
        waiting: entries.length,
        onList: entries.some((entry) => entry.userId === claims.sub),
        offer: mine ? { quantity: offer.quantity, expiresAt: offer.expiresAt } : null,
      });
    });

    post(router, '/api/tiers/:id/waitlist/accept', async (req, res) => {
      const claims = guards.requireUser(req);
      const booking = await waitlistService.accept({
        tierId: req.params.id,
        userId: claims.sub,
        bookingService,
      });
      sendJson(res, 201, booking);
    });

    // What a cancel would refund, so the page can show the amount before the
    // attendee confirms. The cancel recomputes it; this is a preview only.
    get(router, '/api/bookings/:reference/refund-preview', async (req, res) => {
      const claims = guards.requireUser(req);
      const preview = await bookingService.previewRefund(req.params.reference, { userId: claims.sub });
      sendJson(res, 200, preview);
    });

    return router;
  };
}
