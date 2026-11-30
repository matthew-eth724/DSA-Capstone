// My tickets: the attendee's own bookings, with pay and cancel.

import { api } from '../api.js';
import { el, clear, appendChildren, formatMoney, formatDateTime } from '../ui.js';
import { requireSignIn, isSignedIn, mountSessionBar, getUser } from '../session.js';

const STATUS_TEXT = {
  pending: 'Not paid yet',
  paid: 'Paid',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  checked_in: 'Checked in',
};

export function mountTickets(root) {
  mountSessionBar(document.getElementById('session'));

  if (!isSignedIn()) {
    requireSignIn();
    return;
  }

  const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const list = el('ul', { class: 'booking-list' });

  function showError(message) {
    status.replaceChildren(el('span', { class: 'status__error' }, message));
  }

  function showInfo(message) {
    status.replaceChildren(el('span', {}, message));
  }

  function bookingCard(booking) {
    const cardInput = el('input', {
      type: 'text',
      id: `card-${booking.reference}`,
      name: 'card',
      inputmode: 'numeric',
      autocomplete: 'cc-number',
      placeholder: '4242 4242 4242 4242',
    });

    const payButton = el('button', { type: 'button', class: 'button button--primary' }, 'Pay now');
    const cancelButton = el('button', { type: 'button', class: 'button' }, 'Cancel');

    payButton.addEventListener('click', async () => {
      payButton.disabled = true;
      showInfo('Paying…');
      try {
        await api.pay(booking.reference, { cardNumber: cardInput.value });
        showInfo(`Paid. Your reference is ${booking.reference}.`);
        await load();
      } catch (error) {
        // A declined card leaves the booking pending, so paying again works.
        showError(error.code === 'PAYMENT_DECLINED'
          ? 'The card was declined. Try a different card number.'
          : error.message);
        payButton.disabled = false;
      }
    });

    cancelButton.addEventListener('click', async () => {
      cancelButton.disabled = true;
      try {
        await api.cancel(booking.reference);
        showInfo('Booking cancelled.');
        await load();
      } catch (error) {
        showError(error.message);
        cancelButton.disabled = false;
      }
    });

    const payable = booking.status === 'pending';

    return el('li', { class: 'booking' },
      el('div', { class: 'booking__main' },
        el('p', { class: 'booking__ref' }, booking.reference),
        el('p', { class: 'booking__meta' },
          `${booking.quantity} × ${formatMoney(booking.amountCents / booking.quantity)} = ${formatMoney(booking.amountCents)}`),
        el('p', { class: 'booking__meta' }, `Booked ${formatDateTime(booking.createdAt)}`),
        el('p', { class: `badge badge--${booking.status}` }, STATUS_TEXT[booking.status] ?? booking.status),
      ),
      payable
        ? el('div', { class: 'booking__actions' },
          el('div', { class: 'field' },
            el('label', { for: `card-${booking.reference}` }, 'Card number'),
            cardInput,
          ),
          el('div', { class: 'booking__buttons' }, payButton, cancelButton),
        )
        : null,
    );
  }

  async function load() {
    showInfo('Loading your tickets…');
    try {
      const bookings = await api.listMyBookings();
      clear(list);

      if (bookings.length === 0) {
        status.replaceChildren(
          el('span', {}, 'No tickets yet. '),
          el('a', { href: '/' }, 'Find an event'),
        );
        return;
      }

      status.textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'}`;
      appendChildren(list, bookings.map(bookingCard));
    } catch (error) {
      showError(error.message);
    }
  }

  const user = getUser();
  root.replaceChildren(
    el('section', { class: 'tickets' },
      el('h1', {}, 'My tickets'),
      el('p', { class: 'status' }, user ? `Signed in as ${user.email}` : ''),
      status,
      list,
    ),
  );

  void load();
}
