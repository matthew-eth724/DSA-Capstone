// One event: its tiers, a quantity picker, and checkout.

import { api, DECLINE_CARD } from '../api.js';
import {
  el, clear, appendChildren, formatMoney, formatDateTime, startCountdown,
} from '../ui.js';

const MAX_PER_BOOKING = 10;
// Build 4's server has no concept of a hold yet; unpaid bookings expire in
// Build 8. Until then the countdown is a client-side prompt, derived from when
// the booking was made, not a server promise. It says so on screen.
const HOLD_MINUTES = 10;

function holdDeadlineFor(booking) {
  const created = Date.parse(booking.createdAt);
  return Number.isNaN(created) ? Date.now() + HOLD_MINUTES * 60_000 : created + HOLD_MINUTES * 60_000;
}

function readEventId() {
  return new URLSearchParams(window.location.search).get('id');
}

export function mountEvent(root) {
  const eventId = readEventId();

  if (!eventId) {
    root.replaceChildren(
      el('p', { class: 'status status--error' }, 'No event chosen.'),
      el('p', {}, el('a', { href: '/' }, 'Back to all events')),
    );
    return;
  }

  let event;
  let chosenTierId = null;
  let countdown = null;

  function showError(message) {
    status.replaceChildren(el('span', { class: 'status__error' }, message));
  }

  function showInfo(message) {
    status.replaceChildren(el('span', {}, message));
  }

  // --- header ---------------------------------------------------------
  const title = el('h1');
  const meta = el('div', { class: 'event__meta' });

  // --- tiers ----------------------------------------------------------
  const tierList = el('ul', { class: 'tier-list' });

  function tierRow(tier) {
    const soldOut = tier.seatsLeft === 0;
    const isChosen = tier.id === chosenTierId;

    // A sold-out tier cannot be chosen: the radio is disabled, not just styled.
    const radio = el('input', {
      type: 'radio',
      name: 'tier',
      id: `tier-${tier.id}`,
      value: tier.id,
      checked: isChosen,
      disabled: soldOut,
      onchange: () => {
        chosenTierId = tier.id;
        clear(tierList);
        appendChildren(tierList, event.tiers.map(tierRow));
        renderQuantityControls();
      },
    });

    return el('li', { class: `tier${soldOut ? ' tier--soldout' : ''}${isChosen ? ' tier--chosen' : ''}` },
      el('div', { class: 'tier__main' },
        radio,
        el('label', { for: `tier-${tier.id}`, class: 'tier__name' }, tier.name),
        el('span', { class: 'tier__price' },
          tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)),
      ),
      el('p', { class: soldOut ? 'badge badge--soldout' : 'badge' },
        soldOut ? 'Sold out' : `${tier.seatsLeft} left`),
    );
  }

  // --- quantity -------------------------------------------------------
  const quantitySelect = el('select', { id: 'quantity', name: 'quantity' });
  const quantityField = el('div', { class: 'field' },
    el('label', { for: 'quantity' }, 'Number of tickets'),
    quantitySelect,
  );

  function chosenTier() {
    return event.tiers.find((t) => t.id === chosenTierId) ?? null;
  }

  function renderQuantityControls() {
    const tier = chosenTier();
    clear(quantitySelect);

    if (!tier) {
      quantityField.hidden = true;
      bookButton.disabled = true;
      return;
    }

    quantityField.hidden = false;
    // The picker cannot offer more than 10, nor more than the seats left.
    const ceiling = Math.min(MAX_PER_BOOKING, tier.seatsLeft);
    for (let n = 1; n <= ceiling; n += 1) {
      appendChildren(quantitySelect, [el('option', { value: String(n) }, String(n))]);
    }
    bookButton.disabled = ceiling < 1;
    updateTotal();
  }

  function updateTotal() {
    const tier = chosenTier();
    const quantity = Number(quantitySelect.value);
    if (!tier || !Number.isInteger(quantity)) {
      total.textContent = '';
      return;
    }
    total.textContent = `Total ${formatMoney(tier.priceCents * quantity)}`;
  }

  quantitySelect.addEventListener('change', updateTotal);

  // --- checkout -------------------------------------------------------
  const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const total = el('p', { class: 'checkout__total' });
  const checkout = el('section', { class: 'checkout', hidden: true, 'aria-label': 'Checkout' });
  const checkoutRef = el('p', { class: 'checkout__ref' });
  const checkoutHold = el('p', { class: 'checkout__hold' });
  const cardInput = el('input', {
    type: 'text',
    id: 'card',
    name: 'card',
    inputmode: 'numeric',
    autocomplete: 'cc-number',
    placeholder: '4242 4242 4242 4242',
  });
  const payButton = el('button', { type: 'submit', class: 'button button--primary' }, 'Pay now');
  const cancelButton = el('button', { type: 'button', class: 'button' }, 'Cancel booking');

  let currentReference = null;

  const payForm = el('form', {
    class: 'checkout__form',
    onsubmit: (submitEvent) => {
      submitEvent.preventDefault();
      void pay();
    },
  },
  el('div', { class: 'field' },
    el('label', { for: 'card' }, 'Card number'),
    cardInput,
    el('p', { class: 'field__hint' },
      `Mock payment. Any number ending ${DECLINE_CARD.slice(-4)} is declined.`),
  ),
  el('div', { class: 'checkout__actions' }, payButton, cancelButton),
  );

  const bookButton = el('button', {
    type: 'button',
    class: 'button button--primary',
    onclick: () => { void book(); },
  }, 'Book tickets');

  // Checkout is assembled once, here. Its parts are replaced as state changes
  // rather than rebuilt, so the form keeps focus and the countdown is not lost.
  checkout.replaceChildren(checkoutRef, checkoutHold, payForm);

  async function book() {
    const tier = chosenTier();
    if (!tier) return;

    const quantity = Number(quantitySelect.value);
    bookButton.disabled = true;
    showInfo('Booking…');

    try {
      const booking = await api.createBooking({ tierId: tier.id, quantity });
      currentReference = booking.reference;
      enterCheckout(booking);
    } catch (error) {
      showError(error.message ?? 'Could not book those tickets.');
      bookButton.disabled = false;
      // The seats may have gone while the form was open, so re-read.
      void load();
    }
  }

  function enterCheckout(booking) {
    status.replaceChildren();
    bookButton.hidden = true;
    quantityField.hidden = true;
    checkout.hidden = false;

    checkoutRef.textContent = `Booking ${booking.reference} — ${formatMoney(booking.amountCents)}`;
    cardInput.value = '';

    const deadline = holdDeadlineFor(booking);
    countdown?.stop();
    if (deadline) {
      countdown = startCountdown(deadline, {
        onExpire: () => {
          showError('The hold on these seats has expired. Please book again.');
          payButton.disabled = true;
        },
      });
      checkoutHold.replaceChildren(
        el('span', {}, 'Seats held for '), countdown.element,
        el('span', { class: 'checkout__note' }, ' (try to pay before this runs out)'),
      );
    }

    cardInput.focus();
  }

  function leaveCheckout() {
    countdown?.stop();
    countdown = null;
    checkout.hidden = true;
    checkoutHold.replaceChildren();
    bookButton.hidden = false;
    payButton.disabled = false;
    currentReference = null;
  }

  async function pay() {
    if (!currentReference) return;
    payButton.disabled = true;
    showInfo('Paying…');

    try {
      const result = await api.pay(currentReference, { cardNumber: cardInput.value });
      countdown?.stop();
      status.replaceChildren(
        el('span', { class: 'status__ok' },
          `Paid. Your booking reference is ${result.reference}.`),
      );
      checkout.hidden = true;
      checkoutHold.replaceChildren();
      void load();
    } catch (error) {
      // A declined card leaves the booking pending, so paying again is allowed.
      showError(error.code === 'PAYMENT_DECLINED'
        ? 'The card was declined. Try a different card number.'
        : (error.message ?? 'Payment failed.'));
      cardInput.focus();
      cardInput.select();
    } finally {
      payButton.disabled = false;
    }
  }

  cancelButton.addEventListener('click', () => {
    if (!currentReference) return;
    const reference = currentReference;
    void api.cancel(reference)
      .catch(() => { /* already gone is fine */ })
      .finally(() => {
        leaveCheckout();
        showInfo('Booking cancelled. The seats are available again.');
        void load();
      });
  });

  // --- data -----------------------------------------------------------
  async function load() {
    try {
      event = await api.getEvent(eventId);
    } catch (error) {
      root.replaceChildren(
        el('p', { class: 'status status--error' }, error.message ?? 'Event not found.'),
        el('p', {}, el('a', { href: '/' }, 'Back to all events')),
      );
      return;
    }

    title.textContent = event.title;
    meta.replaceChildren(
      el('p', {}, `${event.venue}, ${event.city}`),
      el('p', {}, formatDateTime(event.startsAt)),
    );

    clear(tierList);
    appendChildren(tierList, event.tiers.map(tierRow));

    // A sold-out event leaves nothing to choose, and says so plainly.
    const anyLeft = event.tiers.some((tier) => tier.seatsLeft > 0);
    if (!anyLeft) {
      showInfo('This event is sold out.');
      bookButton.disabled = true;
      quantityField.hidden = true;
    } else {
      if (!chosenTier() || chosenTier().seatsLeft === 0) {
        chosenTierId = event.tiers.find((tier) => tier.seatsLeft > 0)?.id ?? null;
        clear(tierList);
        appendChildren(tierList, event.tiers.map(tierRow));
      }
      renderQuantityControls();
    }
  }

  root.replaceChildren(
    el('p', { class: 'back' }, el('a', { href: '/' }, '← All events')),
    el('article', { class: 'event' },
      title,
      meta,
      el('h2', {}, 'Tickets'),
      tierList,
      quantityField,
      total,
      el('div', { class: 'event__actions' }, bookButton),
      status,
      checkout,
    ),
  );

  void load();
}
