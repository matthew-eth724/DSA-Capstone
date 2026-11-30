// API routes. This layer parses, delegates and picks a status.
//
// It contains no business rules: every decision belongs to a service, and every
// rule inside a service belongs to the domain. If you find a rule here, it is
// in the wrong place.

import { DomainError } from '../domain/errors.js';
import { get, post } from '../http/router.js';
import { sendJson, sendError, statusForCode } from '../http/app.js';

// Until Build 7 signs people in, the caller says who they are. It is not
// authentication and it is not trusted: Build 7 replaces it with a token.
function callerId(req) {
  const value = req.headers['x-user-id'];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', 'x-user-id header is required');
  }
  return value.trim();
}

// Query strings arrive as text. Parsing them into numbers happens here, because
// "what does ?maxPriceCents=abc mean" is a transport question, not a business one.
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
    // Reject non-numeric text here rather than letting Number() turn 'abc'
    // into NaN and produce a confusing error from deeper in the stack.
    const raw = String(query.maxPriceCents).trim();
    if (!/^\d+$/.test(raw)) {
      throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number');
    }
    criteria.maxPriceCents = Number(raw);
  }

  const sortBy = query.sortBy ?? 'date';
  return { criteria, sortBy };
}

function wrap(handler) {
  // The app already turns a thrown DomainError into a response, so this only
  // exists to make each route read as one expression.
  return async (req, res) => handler(req, res);
}

export function registerApiRoutes({ eventService, bookingService }) {
  return (router) => {
    // --- events ---------------------------------------------------------
    post(router, '/api/events', wrap(async (req, res) => {
      const userId = callerId(req);
      const event = await eventService.createEvent({
        ...req.body,
        organizerId: userId,
      });
      sendJson(res, 201, event);
    }));

    post(router, '/api/events/:id/tiers', wrap(async (req, res) => {
      callerId(req);
      const tier = await eventService.addTier(req.params.id, req.body ?? {});
      sendJson(res, 201, tier);
    }));

    post(router, '/api/events/:id/publish', wrap(async (req, res) => {
      callerId(req);
      const event = await eventService.publish(req.params.id);
      sendJson(res, 200, event);
    }));

    post(router, '/api/events/:id/unpublish', wrap(async (req, res) => {
      callerId(req);
      const event = await eventService.unpublish(req.params.id);
      sendJson(res, 200, event);
    }));

    get(router, '/api/events', wrap(async (req, res) => {
      const { criteria, sortBy } = parseQuery(req.query ?? {});
      const events = await eventService.search(criteria, sortBy);
      sendJson(res, 200, { events });
    }));

    get(router, '/api/events/:id', wrap(async (req, res) => {
      const event = await eventService.getEvent(req.params.id);
      sendJson(res, 200, event);
    }));

    // --- bookings -------------------------------------------------------
    post(router, '/api/bookings', wrap(async (req, res) => {
      const userId = callerId(req);
      const booking = await bookingService.book({
        tierId: req.body?.tierId,
        quantity: req.body?.quantity,
        userId,
      });
      sendJson(res, 201, booking);
    }));

    get(router, '/api/bookings/:reference', wrap(async (req, res) => {
      const userId = callerId(req);
      const booking = await bookingService.getBooking(req.params.reference);
      // A booking belongs to one person. Anyone else is told it does not exist.
      if (booking.userId !== userId) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }
      sendJson(res, 200, booking);
    }));

    post(router, '/api/bookings/:reference/pay', wrap(async (req, res) => {
      const userId = callerId(req);
      const booking = await bookingService.pay(req.params.reference, {
        userId,
        cardNumber: req.body?.cardNumber,
      });
      sendJson(res, 200, {
        reference: booking.reference,
        status: booking.status,
        amountCents: booking.amountCents,
      });
    }));

    post(router, '/api/bookings/:reference/cancel', wrap(async (req, res) => {
      const userId = callerId(req);
      const booking = await bookingService.cancel(req.params.reference, { userId });
      sendJson(res, 200, {
        reference: booking.reference,
        status: booking.status,
      });
    }));

    return router;
  };
}

export { sendError, statusForCode };
