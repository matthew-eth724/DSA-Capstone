// Sign in or sign up, on one page with a toggle.
//
// The role is chosen here so the demo can create an organizer. That is safe
// only because the server checks the role on every protected request: a page
// that offered "organizer" to an attendee would change nothing, because
// requireRole would still refuse.

import { api } from '../api.js';
import { el, clear, appendChildren } from '../ui.js';
import {
  saveSession, isSignedIn, mountSessionBar,
} from '../session.js';

function nextUrl() {
  const params = new URLSearchParams(window.location.search);
  const next = params.get('next');
  // Only ever a path on this site. An absolute URL here would make the login
  // page a redirector to anywhere, which is a phishing tool.
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/';
  return next;
}

export function mountLogin(root) {
  mountSessionBar(document.getElementById('session'));

  // Already signed in? Nothing to do here.
  if (isSignedIn()) {
    window.location.replace(nextUrl());
    return;
  }

  const params = new URLSearchParams(window.location.search);
  let mode = params.get('mode') === 'signup' ? 'signup' : 'signin';

  const emailInput = el('input', {
    type: 'email', id: 'email', name: 'email', autocomplete: 'email', required: true,
  });
  const passwordInput = el('input', {
    type: 'password', id: 'password', name: 'password', autocomplete: 'current-password', required: true,
  });
  const roleSelect = el('select', { id: 'role', name: 'role' },
    el('option', { value: 'attendee' }, 'Attendee — book tickets'),
    el('option', { value: 'organizer' }, 'Organizer — run events'),
    el('option', { value: 'staff' }, 'Staff — check people in'),
  );

  const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const submit = el('button', { type: 'submit', class: 'button button--primary' });
  const toggle = el('button', { type: 'button', class: 'button' });
  const heading = el('h1');

  const roleField = el('div', { class: 'field' },
    el('label', { for: 'role' }, 'I am an'),
    roleSelect,
  );
  const passwordHint = el('p', { class: 'field__hint' }, 'At least 8 characters.');

  function paint() {
    const signingUp = mode === 'signup';
    heading.textContent = signingUp ? 'Create an account' : 'Sign in';
    submit.textContent = signingUp ? 'Sign up' : 'Sign in';
    toggle.textContent = signingUp ? 'I already have an account' : 'Create an account';
    roleField.hidden = !signingUp;
    passwordHint.hidden = !signingUp;
    passwordInput.autocomplete = signingUp ? 'new-password' : 'current-password';
    clear(status);
  }

  toggle.addEventListener('click', () => {
    mode = mode === 'signup' ? 'signin' : 'signup';
    paint();
  });

  const form = el('form', {
    class: 'form',
    onsubmit: (submitEvent) => {
      submitEvent.preventDefault();
      void send();
    },
  },
  el('div', { class: 'field' }, el('label', { for: 'email' }, 'Email'), emailInput),
  el('div', { class: 'field' },
    el('label', { for: 'password' }, 'Password'),
    passwordInput,
    passwordHint,
  ),
  roleField,
  el('div', { class: 'form__actions' }, submit, toggle),
  status,
  );

  async function send() {
    submit.disabled = true;
    status.replaceChildren(el('span', {}, mode === 'signup' ? 'Creating account…' : 'Signing in…'));

    try {
      const credentials = {
        email: emailInput.value.trim(),
        password: passwordInput.value,
      };
      const result = mode === 'signup'
        ? await api.signup({ ...credentials, role: roleSelect.value })
        : await api.login(credentials);

      saveSession(result);
      window.location.replace(nextUrl());
    } catch (error) {
      // The server sends the same message for a wrong password and an unknown
      // email, and this page shows it unchanged rather than guessing which.
      status.replaceChildren(el('span', { class: 'status__error' }, error.message));
      submit.disabled = false;
      passwordInput.select();
    }
  }

  paint();
  root.replaceChildren(
    el('section', { class: 'auth' },
      heading,
      el('p', { class: 'auth__lede' },
        'Payments are simulated. Create an organizer account to run events, or a staff account to scan tickets at the door.'),
      form,
    ),
  );

  appendChildren(root, []);
  emailInput.focus();
}
