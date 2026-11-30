// The refund policy, as one pure function.
//
// Pure on purpose: same inputs, same answer, nothing read from the clock or the
// database. That is what makes every boundary cheap to test.
//
//   7 days or more before the start  ->  100%
//   2 days or more before the start  ->   50%
//   under 2 days, or already started ->    0%
//
// An event that has already started throws EVENT_STARTED: that is a different
// situation from "no refund", and the caller should say so rather than
// quietly returning zero.

import { DomainError } from './errors.js';
import { DAY_MS } from '../lib/clock.js';

export const REFUND_TIERS = Object.freeze([
  { minDaysBefore: 7, percentage: 100 },
  { minDaysBefore: 2, percentage: 50 },
]);

export function refundPercentageFor({ startsAt, now }) {
  const startMs = Date.parse(startsAt);
  if (Number.isNaN(startMs)) {
    throw new DomainError('VALIDATION', 'startsAt must be a real date');
  }
  if (now >= startMs) {
    throw new DomainError('EVENT_STARTED', 'The event has already started');
  }

  const msBefore = startMs - now;

  // Compared in whole milliseconds against exact day counts, not by rounding to
  // days first: "6 days 23 hours" must fall in the 50% band, and rounding would
  // quietly promote it to 100%.
  for (const tier of REFUND_TIERS) {
    if (msBefore >= tier.minDaysBefore * DAY_MS) return tier.percentage;
  }
  return 0;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a whole number of at least 0');
  }

  const percentage = refundPercentageFor({ startsAt, now });

  // Math.floor, as the brief asks: the attendee is never refunded more than the
  // policy allows, so a half-kobo is dropped rather than rounded up.
  const refundCents = Math.floor((amountCents * percentage) / 100);

  return {
    percentage,
    refundCents,
    keptCents: amountCents - refundCents,
  };
}
