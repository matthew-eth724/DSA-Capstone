// The browse page: search, filter, sort, and a list of event cards.

import { api } from '../api.js';
import {
  el, clear, appendChildren, formatMoney, formatDateTime,
} from '../ui.js';

// Places an event can be in. Two kinds sit here because organizers pick from the
// same list: the cities where events actually happen, and the states people also
// search by. They are grouped in the dropdown so the mixed list reads as
// deliberate rather than as a mistake.
const CITIES = [
  'Lagos Mainland', 'Lagos Island', 'Port Harcourt', 'Abuja', 'Kano',
  'Calabar', 'Uyo', 'Ibadan', 'Warri', 'Aba',
];

const STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue',
  'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers',
  'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];

const SORTS = [
  { value: 'date', label: 'Date, soonest first' },
  { value: 'price', label: 'Price, cheapest first' },
  { value: 'availability', label: 'Most seats left' },
];

// The card is one link target: the title has a stretched ::after, so clicking
// anywhere on the card opens the event, while the markup stays a real <a> for
// keyboard users and screen readers.
function eventCard(event) {
  const soldOut = event.seatsLeft === 0;
  const seatsText = soldOut
    ? 'Sold out'
    : `${event.seatsLeft} seat${event.seatsLeft === 1 ? '' : 's'} left`;

  return el('li', { class: 'card' },
    el('div', { class: 'card__body' },
      el('p', {
        class: soldOut ? 'badge badge--soldout' : 'badge',
      }, seatsText),
      el('h2', { class: 'card__title' },
        el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}` }, event.title),
      ),
      el('p', { class: 'card__meta' }, `${event.venue} · ${event.city}`),
      el('p', { class: 'card__meta' }, formatDateTime(event.startsAt)),
      el('p', { class: 'card__price' },
        event.cheapestPriceCents === 0 ? 'Free' : `From ${formatMoney(event.cheapestPriceCents)}`,
      ),
    ),
  );
}

export function mountHome(root) {
  // The controls. Every one has a label, so a screen reader announces it.
  const searchInput = el('input', {
    type: 'search',
    id: 'f-q',
    name: 'q',
    placeholder: 'Search by name or venue',
    autocomplete: 'off',
  });

  const citySelect = el('select', { id: 'f-city', name: 'city' },
    el('option', { value: '' }, 'All cities'),
    el('optgroup', { label: 'Cities' },
      ...CITIES.map((city) => el('option', { value: city }, city)),
    ),
    el('optgroup', { label: 'States' },
      ...STATES.map((state) => el('option', { value: state }, state)),
    ),
  );

  const priceInput = el('input', {
    type: 'number',
    id: 'f-price',
    name: 'maxPrice',
    min: '0',
    step: '1',
    // The user types naira; the API wants kobo. Conversion happens in one place.
    placeholder: 'e.g. 6000',
  });

  const sortSelect = el('select', { id: 'f-sort', name: 'sortBy' },
    ...SORTS.map((sort) => el('option', { value: sort.value }, sort.label)),
  );

  const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const list = el('ul', { class: 'card-list' });

  // Price and sort are used less often than name and city, so they live behind a
  // toggle. The panel is `hidden` rather than removed, so the controls keep their
  // values and their handlers while collapsed.
  const more = el('div', { class: 'filters__more', id: 'f-more', hidden: true },
    el('div', { class: 'field' },
      el('label', { for: 'f-price' }, 'Maximum price (₦)'),
      priceInput,
    ),
    el('div', { class: 'field' },
      el('label', { for: 'f-sort' }, 'Sort by'),
      sortSelect,
    ),
  );

  const moreToggle = el('button', {
    type: 'button',
    class: 'filters__toggle',
    'aria-expanded': 'false',
    'aria-controls': 'f-more',
    onclick: () => {
      const open = more.hidden;
      more.hidden = !open;
      moreToggle.setAttribute('aria-expanded', String(open));
      moreToggle.textContent = open ? 'Fewer filters' : 'More filters';
    },
  }, 'More filters');

  const form = el('form', {
    class: 'filters',
    onsubmit: (submitEvent) => {
      submitEvent.preventDefault();
    },
  },
  el('div', { class: 'field' },
    el('label', { for: 'f-q' }, 'Search'),
    searchInput,
  ),
  el('div', { class: 'field' },
    el('label', { for: 'f-city' }, 'City'),
    citySelect,
  ),
  moreToggle,
  more);

  let requestId = 0;

  async function refresh() {
    // Typing fires many requests. Only the newest one is allowed to paint, so a
    // slow earlier reply cannot overwrite a newer one.
    requestId += 1;
    const current = requestId;

    const rawPrice = priceInput.value.trim();
    const criteria = {
      q: searchInput.value.trim() || undefined,
      city: citySelect.value || undefined,
      sortBy: sortSelect.value,
    };

    if (rawPrice !== '') {
      const naira = Number(rawPrice);
      if (!Number.isFinite(naira) || naira < 0) {
        status.textContent = 'Maximum price must be a number of 0 or more.';
        return;
      }
      criteria.maxPriceCents = Math.round(naira * 100);
    }

    status.textContent = 'Loading…';

    try {
      const events = await api.listEvents(criteria);
      if (current !== requestId) return;

      clear(list);
      if (events.length === 0) {
        status.textContent = 'No events match those filters.';
        appendChildren(list, [
          el('li', { class: 'empty' }, 'Try a different search, city or price.'),
        ]);
        return;
      }
      status.textContent = `${events.length} event${events.length === 1 ? '' : 's'}`;
      appendChildren(list, events.map(eventCard));
    } catch (error) {
      if (current !== requestId) return;
      status.textContent = error.message ?? 'Could not load events.';
    }
  }

  for (const control of [searchInput, citySelect, priceInput, sortSelect]) {
    control.addEventListener('input', refresh);
    control.addEventListener('change', refresh);
  }

  root.replaceChildren(
    el('section', { class: 'browse' },
      el('div', { class: 'page-head' },
        el('h1', {}, 'Events'),
        el('p', { class: 'page-head__lede' },
          'Live in Lagos Mainland, Lagos Island, Port Harcourt, Abuja and beyond. Pick one and book a seat.'),
      ),
      form,
      status,
      list,
    ),
  );

  refresh();
}
