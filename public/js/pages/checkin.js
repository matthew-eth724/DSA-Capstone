// The door: paste or type a ticket code, and admit or refuse.
//
// The page makes no decisions. It sends the code and shows whatever the server
// says, because whether a ticket is valid is a rule, and rules live on the server.
// Anyone can open this page; only a staff token gets past the route.

import { api } from '../api.js';
import { el, clear } from '../ui.js';
import { mountSessionBar, isSignedIn, hasRole, getUser } from '../session.js';

const OUTCOME = {
  OK: { class: 'outcome--ok', label: 'Admitted' },
  DUPLICATE: { class: 'outcome--warn', label: 'Already used' },
  INVALID: { class: 'outcome--error', label: 'Refused' },
  WRONG_EVENT: { class: 'outcome--error', label: 'Wrong event' },
  FORBIDDEN: { class: 'outcome--error', label: 'Not allowed' },
  RATE_LIMITED: { class: 'outcome--warn', label: 'Slow down' },
};

export function mountCheckin(root) {
  mountSessionBar(document.getElementById('session'));

  if (!isSignedIn()) {
    root.replaceChildren(
      el('h1', {}, 'Check in'),
      el('p', { class: 'status' }, 'Sign in with a staff account to scan tickets. ',
        el('a', { href: '/login.html?next=%2Fcheckin.html' }, 'Sign in')),
    );
    return;
  }

  if (!hasRole('staff')) {
    root.replaceChildren(
      el('h1', {}, 'Check in'),
      el('p', { class: 'status status--error' },
        `This page is for staff. Your account is an ${getUser()?.role ?? 'attendee'} account.`),
      el('p', {}, el('a', { href: '/events.html' }, 'Browse events instead')),
    );
    return;
  }

  const codeInput = el('input', {
    type: 'text',
    id: 'code',
    name: 'code',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    placeholder: 'Paste the ticket code',
  });

  const outcome = el('div', { class: 'outcome', role: 'status', 'aria-live': 'assertive' });

  function showOutcome(kind, title, detail) {
    const style = OUTCOME[kind] ?? OUTCOME.INVALID;
    clear(outcome);
    outcome.className = `outcome ${style.class}`;
    outcome.append(
      el('p', { class: 'outcome__title' }, `${style.label}: ${title}`),
    );
    if (detail) outcome.append(el('p', { class: 'outcome__detail' }, detail));
  }

  const form = el('form', {
    class: 'form',
    onsubmit: (submitEvent) => {
      submitEvent.preventDefault();
      void submit();
    },
  },
  el('div', { class: 'field' },
    el('label', { for: 'code' }, 'Ticket code'),
    codeInput,
    el('p', { class: 'field__hint' },
      'Scanning the QR fills this in. Typing works too, if the code is damaged.'),
  ),
  el('div', { class: 'form__actions' },
    el('button', { type: 'submit', class: 'button button--primary' }, 'Check in'),
  ),
  outcome,
  );

  async function submit() {
    const code = codeInput.value.trim();
    if (code === '') {
      showOutcome('INVALID', 'No code', 'Paste or type a ticket code first.');
      return;
    }

    try {
      const result = await api.checkin({ code });
      showOutcome('OK', result.reference,
        `${result.quantity} ticket(s), checked in at ${new Date(result.checkedInAt).toLocaleTimeString()}`);
      codeInput.value = '';
      codeInput.focus();
    } catch (error) {
      const detail = error.code === 'DUPLICATE' && error.details?.checkedInAt
        ? `First used at ${new Date(error.details.checkedInAt).toLocaleTimeString()}`
        : error.message;
      showOutcome(error.code ?? 'INVALID', 'see details', detail);
      codeInput.select();
    }
  }

  root.replaceChildren(
    el('section', { class: 'checkin' },
      el('h1', {}, 'Check in'),
      el('p', { class: 'checkin__lede' }, 'Scan a ticket at the door. A second scan is refused.'),
      form,
    ),
  );

  codeInput.focus();
}
