// Signed ticket tokens for the QR code at the door.
//
// A ticket code is signed, not encrypted. Anyone who scans it can read the
// payload; the signature is what proves it was not edited. So the payload holds
// only two things:
//
//   ref  the booking reference
//   iat  when the code was issued, in seconds
//
// No name, no email, no amount. A code is shown to a stranger at a door and
// photographed on phones, so it carries nothing that could identify the person.
//
// The ticket secret is SEPARATE from the login token secret on purpose. A leaked
// ticket secret must not let somebody mint a session, and rotating one must not
// log everyone out.

import { createHmac, timingSafeEqual } from 'node:crypto';

const MIN_SECRET_LENGTH = 32;

function sign(payloadPart, secret) {
  return createHmac('sha256', secret).update(payloadPart).digest('base64url');
}

export function loadTicketSecret(env = process.env) {
  const secret = env.TICKET_SECRET;
  if (!secret) {
    // No default. A built-in default would mean every deployment shares it and
    // the signature would protect nothing.
    throw new Error('TICKET_SECRET is not set. Set it to at least 32 random characters.');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`TICKET_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  return secret;
}

export function signTicket({ reference }, { secret, now = () => Date.now() }) {
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new TypeError('signTicket needs a booking reference');
  }

  // Short on purpose: every byte has to survive a QR code and a phone camera.
  const payload = { ref: reference.trim(), iat: Math.floor(now() / 1000) };
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${payloadPart}.${sign(payloadPart, secret)}`;
}

export class TicketError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TicketError';
    this.code = code; // always INVALID when a code cannot be trusted
  }
}

// Returns { reference, issuedAt } or throws TicketError('INVALID', ...).
// Every failure is the same code, because telling a forger what was wrong with
// their forgery is a gift.
export function verifyTicket(token, { secret }) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new TicketError('INVALID', 'That is not a ticket code');
  }

  // A scanned code may arrive with whitespace or a newline pasted in.
  const parts = token.trim().split('.');
  if (parts.length !== 2) {
    throw new TicketError('INVALID', 'That is not a ticket code');
  }
  const [payloadPart, signaturePart] = parts;

  const expected = sign(payloadPart, secret);
  const given = Buffer.from(signaturePart);
  const wanted = Buffer.from(expected);

  // Constant time: the time taken must not reveal how much of the signature was
  // right, or a forger could build a valid one character by character.
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw new TicketError('INVALID', 'That ticket code is not valid');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    throw new TicketError('INVALID', 'That ticket code is not valid');
  }

  if (typeof payload?.ref !== 'string' || payload.ref === '') {
    throw new TicketError('INVALID', 'That ticket code is not valid');
  }

  return { reference: payload.ref, issuedAt: payload.iat ?? null };
}

// What goes into the QR image. The reference alone is not enough — it could be
// guessed — and this is small enough to scan reliably.
export function ticketCodeFor(booking, { secret, now }) {
  return signTicket({ reference: booking.reference }, { secret, now });
}
