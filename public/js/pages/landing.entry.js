// Entry point for the landing page at /.
//
// Kept in a file rather than inline in the HTML: the Content-Security-Policy
// allows scripts only from this origin, so an inline <script> is blocked. The fix
// is to move it, not to weaken the policy.
//
// The page is static HTML with one live part: the first few events, so the
// schedule on the landing page is the real schedule and not a claim about it. If
// the fetch fails the markup already holds one real row, so the section cannot
// render empty.

import { api } from '../api.js';
import { mountSessionBar } from '../session.js';

const list = document.getElementById('landing-events');
const SHOWN = 4;

function money(cents) {
  if (cents === 0) return 'Free';
  return `₦${(cents / 100).toLocaleString('en-NG')}`;
}

function row(event) {
  const li = document.createElement('li');
  li.className = 'sheet__row';

  const name = document.createElement('a');
  name.className = 'sheet__name';
  name.href = `/event.html?id=${encodeURIComponent(event.id)}`;
  name.textContent = event.title;

  const where = document.createElement('span');
  where.className = 'sheet__where';
  where.textContent = `${event.venue}, ${event.city}`;

  const price = document.createElement('span');
  price.className = 'sheet__price';
  price.textContent = money(event.cheapestPriceCents);

  li.append(name, where, price);
  return li;
}

async function fillSchedule() {
  if (!list) return;
  try {
    const events = await api.listEvents({ sortBy: 'date' });
    if (events.length === 0) return;
    list.replaceChildren(...events.slice(0, SHOWN).map(row));
  } catch {
    // The static first row stays. A landing page should not go blank because a
    // request failed.
  }
}

mountSessionBar(document.getElementById('session'));
fillSchedule();
