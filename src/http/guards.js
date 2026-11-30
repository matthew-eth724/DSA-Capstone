// Authentication and authorization.
//
// Authentication answers "who is this?" — a valid signed token.
// Authorization answers "are they allowed?" — a role, or ownership of the thing
// they are touching. They are different questions and are checked separately,
// because a valid token from the wrong person must still be refused.
//
// Every check here runs on the server. A hidden button in the page is a
// convenience, never a protection.

import { DomainError } from '../domain/errors.js';
import { readBearerToken, verifyToken } from '../lib/token.js';

export function createGuards({ secret, now }) {
  // Returns the claims, or throws. Use for any route that needs a signed-in user.
  function requireUser(req) {
    const token = readBearerToken(req);
    try {
      req.user = verifyToken(token, { secret, now });
      return req.user;
    } catch {
      // Every token failure — missing, edited, expired, wrong algorithm — is the
      // same answer. Telling the client which one it was helps only an attacker.
      throw new DomainError('UNAUTHENTICATED', 'Sign in to continue');
    }
  }

  // Returns the claims only when the role matches.
  function requireRole(req, ...roles) {
    const user = requireUser(req);
    if (!roles.includes(user.role)) {
      throw new DomainError('FORBIDDEN', 'Your role cannot do that');
    }
    return user;
  }

  // The current user, or null. For routes that behave differently when signed in
  // but are still open to visitors.
  function optionalUser(req) {
    const token = readBearerToken(req);
    if (!token) return null;
    try {
      return verifyToken(token, { secret, now });
    } catch {
      return null;
    }
  }

  return { requireUser, requireRole, optionalUser };
}

// Ownership of a booking. A stranger is told NOT_FOUND rather than FORBIDDEN, so
// a reference code cannot be used to probe which bookings exist.
export function assertBookingOwner(claims, booking) {
  if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
  if (booking.userId !== claims.sub) {
    throw new DomainError('NOT_FOUND', 'Booking not found');
  }
  return booking;
}

// Ownership of an event. Here FORBIDDEN is right: the event exists and is
// public, so there is no secret to protect — only the right to change it.
export function assertEventOwner(claims, event) {
  if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
  if (event.organizerId !== claims.sub) {
    throw new DomainError('FORBIDDEN', 'This event belongs to another organizer');
  }
  return event;
}
