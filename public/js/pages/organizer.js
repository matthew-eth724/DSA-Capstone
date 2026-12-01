// The organizer dashboard: create events, add tiers, publish.
//
// Nothing here is protected by the page. Every action goes to the server, which
// checks the role again. Hiding this page from an attendee saves them a
// pointless click; it is not the security boundary.

import { api } from '../api.js';
import { el, clear, appendChildren, formatMoney, formatDateTime } from '../ui.js';
import {
  mountSessionBar, isSignedIn, hasRole, requireSignIn, getUser,
} from '../session.js';

export function mountOrganizer(root) {
  mountSessionBar(document.getElementById('session'));

  if (!isSignedIn()) {
    requireSignIn();
    return;
  }
  if (!hasRole('organizer')) {
    root.replaceChildren(
      el('h1', {}, 'My events'),
      el('p', { class: 'status status--error' },
        'This page is for organizers. Your account is an ',
        getUser()?.role ?? 'attendee',
        ' account.'),
      el('p', {}, el('a', { href: '/events.html' }, 'Browse events instead')),
    );
    return;
  }

  const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const eventList = el('ul', { class: 'organizer-list' });

  const showError = (message) => status.replaceChildren(el('span', { class: 'status__error' }, message));
  const showInfo = (message) => status.replaceChildren(el('span', {}, message));

  // --- create event form ----------------------------------------------
  const titleInput = el('input', { type: 'text', id: 'title', name: 'title', required: true });
  const cityInput = el('input', { type: 'text', id: 'city', name: 'city', required: true });
  const venueInput = el('input', { type: 'text', id: 'venue', name: 'venue' });
  const dateInput = el('input', { type: 'datetime-local', id: 'startsAt', name: 'startsAt', required: true });

  const createForm = el('form', {
    class: 'form',
    onsubmit: (submitEvent) => {
      submitEvent.preventDefault();
      void createEvent();
    },
  },
  el('div', { class: 'field' }, el('label', { for: 'title' }, 'Event title'), titleInput),
  el('div', { class: 'field' }, el('label', { for: 'city' }, 'City'), cityInput),
  el('div', { class: 'field' }, el('label', { for: 'venue' }, 'Venue'), venueInput),
  el('div', { class: 'field' },
    el('label', { for: 'startsAt' }, 'Starts at'),
    dateInput,
    el('p', { class: 'field__hint' }, 'Dates and times are in your local timezone.'),
  ),
  el('div', { class: 'form__actions' },
    el('button', { type: 'submit', class: 'button button--primary' }, 'Create draft'),
  ),
  );

  async function createEvent() {
    showInfo('Creating…');
    try {
      // datetime-local gives "2026-12-05T17:00". Converting to an instant here
      // means the server only ever deals with absolute times.
      const startsAt = new Date(dateInput.value);
      if (Number.isNaN(startsAt.getTime())) {
        showError('Choose a start date and time.');
        return;
      }

      await api.createEvent({
        title: titleInput.value.trim(),
        city: cityInput.value.trim(),
        venue: venueInput.value.trim(),
        startsAt: startsAt.toISOString(),
      });

      createForm.reset();
      showInfo('Draft created. Add a ticket tier, then publish.');
      await load();
    } catch (error) {
      showError(error.message);
    }
  }

  // --- a tier form for one event --------------------------------------
  function tierForm(event) {
    const nameInput = el('input', { type: 'text', id: `tier-name-${event.id}`, placeholder: 'General', required: true });
    const priceInput = el('input', {
      type: 'number', id: `tier-price-${event.id}`, min: '0', step: '1', placeholder: '5000', required: true,
    });
    const capacityInput = el('input', {
      type: 'number', id: `tier-cap-${event.id}`, min: '1', step: '1', placeholder: '100', required: true,
    });

    return el('form', {
      class: 'form form--inline',
      onsubmit: (submitEvent) => {
        submitEvent.preventDefault();
        void addTier();
      },
    },
    el('div', { class: 'field' },
      el('label', { for: `tier-name-${event.id}` }, 'Tier name'), nameInput),
    el('div', { class: 'field' },
      el('label', { for: `tier-price-${event.id}` }, 'Price (₦)'), priceInput),
    el('div', { class: 'field' },
      el('label', { for: `tier-cap-${event.id}` }, 'Capacity'), capacityInput),
    el('div', { class: 'form__actions' },
      el('button', { type: 'submit', class: 'button' }, 'Add tier')),
    );

    async function addTier() {
      showInfo('Adding tier…');
      try {
        const naira = Number(priceInput.value);
        const capacity = Number(capacityInput.value);
        if (!Number.isFinite(naira) || naira < 0) {
          showError('Price must be a number of 0 or more.');
          return;
        }
        // The user types naira; the API takes kobo. One conversion, here.
        await api.addTier(event.id, {
          name: nameInput.value.trim(),
          priceCents: Math.round(naira * 100),
          capacity,
        });
        showInfo('Tier added.');
        await load();
      } catch (error) {
        showError(error.message);
      }
    }
  }

  function eventCard(event) {
    const publishButton = el('button', {
      type: 'button',
      class: 'button button--primary',
      disabled: event.tierCount === 0,
      title: event.tierCount === 0 ? 'Add a ticket tier first' : '',
    }, event.status === 'published' ? 'Unpublish' : 'Publish');

    publishButton.addEventListener('click', async () => {
      publishButton.disabled = true;
      try {
        if (event.status === 'published') await api.unpublishEvent(event.id);
        else await api.publishEvent(event.id);
        await load();
      } catch (error) {
        showError(error.message);
        publishButton.disabled = false;
      }
    });

    return el('li', { class: 'organizer-event' },
      el('div', { class: 'organizer-event__head' },
        el('h2', {}, event.title),
        el('p', { class: `badge badge--${event.status}` }, event.status),
      ),
      el('p', { class: 'card__meta' }, `${event.venue ? `${event.venue}, ` : ''}${event.city}`),
      el('p', { class: 'card__meta' }, formatDateTime(event.startsAt)),
      el('p', { class: 'card__meta' },
        event.tierCount === 0
          ? 'No tiers yet — add one before publishing.'
          : `${event.tierCount} tier(s), ${event.seatsLeft} seat(s) left, from ${formatMoney(event.cheapestPriceCents)}`),
      event.tierCount > 0
        ? el('ul', { class: 'tier-summary' },
          ...event.tiers.map((tier) => el('li', {},
            `${tier.name}: ${formatMoney(tier.priceCents)}, ${tier.capacity} seats, ${tier.sold} sold`)))
        : null,
      tierForm(event),
      el('div', { class: 'organizer-event__actions' }, publishButton),
    );
  }

  async function load() {
    showInfo('Loading your events…');
    try {
      const events = await api.listMyEvents();
      clear(eventList);

      if (events.length === 0) {
        status.textContent = 'No events yet. Create one above.';
        return;
      }

      status.textContent = `${events.length} event${events.length === 1 ? '' : 's'}`;
      appendChildren(eventList, events.map(eventCard));
    } catch (error) {
      showError(error.message);
    }
  }

  root.replaceChildren(
    el('section', { class: 'organizer' },
      el('div', { class: 'page-head' },
        el('h1', {}, 'My events'),
        el('p', { class: 'page-head__lede' },
          'Create an event, add ticket tiers, then publish when it is ready.'),
      ),
      status,
      eventList,
      el('h2', {}, 'Create an event'),
      createForm,
    ),
  );

  void load();
}
