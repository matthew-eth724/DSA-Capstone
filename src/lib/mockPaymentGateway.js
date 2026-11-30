// A fake payment gateway. No network, no real card, no card number.
//
// The point of a mock is that it is deterministic enough to test: a card number
// ending in 0002 is declined, everything else succeeds. Build 9 will still use
// it for the demo.

const DECLINE_SUFFIX = '0002';

export function createMockPaymentGateway({ delayMs = 0 } = {}) {
  let chargeCount = 0;
  let refundCount = 0;
  let refundedTotalCents = 0;

  return {
    // Returns { ok: true, chargeId } or { ok: false, reason }.
    // It never throws for a decline: a declined card is an expected answer, not
    // an error, so the service decides what a decline means.
    async charge({ amountCents, currency = 'NGN', cardNumber }) {
      if (!Number.isInteger(amountCents) || amountCents < 0) {
        throw new TypeError('charge() needs a whole, non-negative amountCents');
      }

      chargeCount += 1;

      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      // A test card. Nothing here is sensitive, and the real number is never sent.
      if (typeof cardNumber === 'string' && cardNumber.trim().endsWith(DECLINE_SUFFIX)) {
        return { ok: false, reason: 'card_declined' };
      }

      return {
        ok: true,
        chargeId: `chg_${chargeCount.toString().padStart(6, '0')}`,
        amountCents,
        currency,
      };
    },

    // Giving money back. A refund of nothing is not an error; it is recorded and
    // returns ok with zero, so a caller can tell "refunded 0" from "refund
    // failed". A test asserts the total, which is how "refunded exactly once"
    // gets proved rather than assumed.
    async refund({ amountCents, chargeId }) {
      if (!Number.isInteger(amountCents) || amountCents < 0) {
        throw new TypeError('refund() needs a whole, non-negative amountCents');
      }
      refundCount += 1;
      refundedTotalCents += amountCents;
      return {
        ok: true,
        refundId: `rf_${String(refundCount).padStart(6, '0')}`,
        amountCents,
        chargeId,
      };
    },

    // Lets a test prove "the card was charged only once".
    get chargeCount() {
      return chargeCount;
    },

    get refundCount() {
      return refundCount;
    },

    get refundedTotalCents() {
      return refundedTotalCents;
    },
  };
}
