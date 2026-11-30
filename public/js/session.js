// Session: the signed-in user and their token.
//
// The token lives in localStorage so a refresh does not sign you out. That is a
// real trade-off and worth naming: any script running on this origin can read
// localStorage, so an XSS bug would leak the token. The alternative — an
// httpOnly cookie — is not available here without cookie handling on the
// server, and this build's scope is tokens. The mitigation that matters is the
// one already in place: every page inserts data with textContent, never
// innerHTML, so there is no XSS hole to begin with.

const TOKEN_KEY = 'ticketing.token';
const USER_KEY = 'ticketing.user';

function safeParse(value) {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    // Private browsing can throw on access. Signed-out is the safe fallback.
    return null;
  }
}

export function getUser() {
  try {
    return safeParse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

export function isSignedIn() {
  return Boolean(getToken());
}

export function hasRole(...roles) {
  const user = getUser();
  return Boolean(user && roles.includes(user.role));
}

export function saveSession({ token, user }) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

// Sends the browser to the login page, remembering where it was going.
export function requireSignIn() {
  const next = `${window.location.pathname}${window.location.search}`;
  window.location.href = `/login.html?next=${encodeURIComponent(next)}`;
}

// Renders the header's session area: who you are, and links that fit your role.
import { el } from './ui.js';

export function mountSessionBar(container) {
  const user = getUser();

  if (!user) {
    container.replaceChildren(
      el('a', { href: '/login.html' }, 'Sign in'),
      el('a', { href: '/login.html?mode=signup' }, 'Sign up'),
    );
    return;
  }

  const links = [el('a', { href: '/tickets.html' }, 'My tickets')];
  if (user.role === 'organizer') {
    links.push(el('a', { href: '/organizer.html' }, 'My events'));
  }

  const signOut = el('button', { type: 'button', class: 'link-button' }, 'Sign out');
  signOut.addEventListener('click', () => {
    clearSession();
    window.location.href = '/';
  });

  container.replaceChildren(
    ...links,
    el('span', { class: 'session__who' }, `${user.email} (${user.role})`),
    signOut,
  );
}
