// My tickets: the attendee's own bookings, with pay and cancel.

import { api } from '../api.js';
import { el, clear, appendChildren, formatMoney, formatDateTime } from '../ui.js';
import { requireSignIn, isSignedIn, mountSessionBar, getUser } from '../session.js';
import { qrDataUrl } from '../qr.js';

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

  // A QR image plus the code as text, so a scan failure is not a dead end: staff
  // can type the code in.
  function ticketQr(booking) {
    const img = el('img', {
      class: 'ticket-qr__image',
      src: qrDataUrl(booking.ticketCode, { scale: 5, margin: 3 }),
      // Alt text describes the purpose; the code itself is shown beside it and is
      // unreadable out loud, so it is not repeated here.
      alt: `QR code for booking ${booking.reference}`,
      width: '150',
      height: '150',
    });

    return el('div', { class: 'ticket-qr' },
      img,
      el('p', { class: 'ticket-qr__hint' }, 'Show this at the door.'),
      el('p', { class: 'ticket-qr__code' }, booking.ticketCode),
    );
  }

  function bookingCard(booking) {
    // Declared first: the cancel handler below appends the confirmation into it,
    // and a handler that ran before this line would hit a dead reference.
    const bookingBody = el('div', { class: 'booking__body' });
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

    // Cancelling shows the refund first, then asks for confirmation. An attendee
    // should never learn the amount after the money is already decided.
    cancelButton.addEventListener('click', async () => {
      cancelButton.disabled = true;
      let preview;
      try {
        preview = await api.refundPreview(booking.reference);
      } catch (error) {
        showError(error.message);
        cancelButton.disabled = false;
        return;
      }

      const question = el('div', { class: 'confirm', role: 'group', 'aria-label': 'Confirm cancel' },
        el('p', { class: 'confirm__text' },
          preview.refundable
            ? `Cancel this booking? You will be refunded ${formatMoney(preview.refundCents)} (${preview.percentage}% of ${formatMoney(preview.amountCents)}).`
            : 'Cancel this unpaid booking? No payment was taken, so there is nothing to refund.'),
      );

      const yes = el('button', { type: 'button', class: 'button button--danger' }, 'Yes, cancel');
      const no = el('button', { type: 'button', class: 'button' }, 'Keep my booking');

      no.addEventListener('click', () => {
        clear(question);
        cancelButton.disabled = false;
        cancelButton.focus();
      });

      yes.addEventListener('click', async () => {
        yes.disabled = true;
        try {
          await api.cancel(booking.reference);
          showInfo(preview.refundable
            ? `Booking cancelled. ${formatMoney(preview.refundCents)} refunded.`
            : 'Booking cancelled.');
          await load({ keepMessage: true });
        } catch (error) {
          showError(error.message);
          yes.disabled = false;
        }
      });

      appendChildren(question, [el('div', { class: 'confirm__actions' }, yes, no)]);
      bookingBody.append(question);
      yes.focus();
    });

    // Cancelling is allowed for pending and paid bookings both, so the actions
    // block is not only for unpaid ones. Paying still needs a card.
    const payable = booking.status === 'pending';
    const cancellable = booking.status === 'pending' || booking.status === 'paid';

    return el('li', { class: 'booking' },
      el('div', { class: 'booking__main' },
        el('p', { class: 'booking__ref' }, booking.reference),
        el('p', { class: 'booking__meta' },
          `${booking.quantity} × ${formatMoney(booking.amountCents / booking.quantity)} = ${formatMoney(booking.amountCents)}`),
        el('p', { class: 'booking__meta' }, `Booked ${formatDateTime(booking.createdAt)}`),
        el('p', { class: `badge badge--${booking.status}` }, STATUS_TEXT[booking.status] ?? booking.status),
      ),
      // The QR for a paid ticket. Drawn from the server-signed ticket code, so a
      // screenshot cannot be edited into a valid one.
      booking.ticketCode ? ticketQr(booking) : null,
      cancellable
        ? el('div', { class: 'booking__actions' },
          payable
            ? el('div', { class: 'field' },
              el('label', { for: `card-${booking.reference}` }, 'Card number'),
              cardInput,
            )
            : null,
          el('div', { class: 'booking__buttons' },
            payable ? payButton : null,
            cancelButton),
        )
        : null,
      bookingBody,
    );
  }

  // `keepMessage` exists because load() runs after actions like cancel, and its
  // own status text would otherwise wipe the outcome the user needs to read.
  async function load({ keepMessage = false } = {}) {
    if (!keepMessage) showInfo('Loading your tickets…');
    try {
      const bookings = await api.listMyBookings();
      clear(list);

      if (bookings.length === 0) {
        if (!keepMessage) {
          status.replaceChildren(
            el('span', {}, 'No tickets yet. '),
            el('a', { href: '/events.html' }, 'Find an event'),
          );
        }
        return;
      }

      if (!keepMessage) {
        status.textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'}`;
      }
      appendChildren(list, bookings.map(bookingCard));
    } catch (error) {
      showError(error.message);
    }
  }

  const user = getUser();
  root.replaceChildren(
    el('section', { class: 'tickets' },
      el('div', { class: 'page-head' },
        el('h1', {}, 'My tickets'),
        // The signed-in line is a caption, not a live status. It used to share the
        // .status class with the live message, which meant two .status nodes on the
        // page and a check reading the wrong one.
        el('p', { class: 'page-head__lede' },
          user ? `Signed in as ${user.email}` : ''),
      ),
      status,
      list,
    ),
  );

  void load();
}
