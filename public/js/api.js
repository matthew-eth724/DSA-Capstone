// The only file the pages talk to for data.
//
// Every function returns a promise and rejects with an error carrying a `code`
// and a `message`, the same shape the pages already handled against mock data.
// That is deliberate: swapping the mock for the real API changed this file and
// nothing else in the pages.

import { getToken, clearSession } from './session.js';

const JSON_HEADERS = { 'content-type': 'application/json' };

export class ApiError extends Error {
  constructor(code, message, status, details = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    // Extras the server sent with the error, such as when a ticket was first
    // used. Kept so the page can show them without re-parsing the response.
    this.details = details;
  }
}

async function request(method, path, { body, auth = true } = {}) {
  const headers = { ...JSON_HEADERS };
  if (auth) {
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // A network failure is not an API error; say so plainly.
    throw new ApiError('NETWORK', 'Could not reach the server. Check your connection.', 0);
  }

  const text = await response.text();
  let payload = null;
  try {
    payload = text === '' ? null : JSON.parse(text);
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const code = payload?.error?.code ?? 'UNKNOWN';
    const message = payload?.error?.message ?? `Request failed (${response.status})`;

    // A rejected token means the session is no longer usable. Clearing it here
    // stops every later request sending a token that is known to be dead.
    if (response.status === 401) clearSession();

    throw new ApiError(code, message, response.status, payload?.error?.details ?? {});
  }

  return payload;
}

// Turning UI criteria into query parameters belongs here, next to the request.
function toQueryString({ q, city, maxPriceCents, sortBy } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (city) params.set('city', city);
  if (maxPriceCents !== undefined && maxPriceCents !== null) {
    params.set('maxPriceCents', String(maxPriceCents));
  }
  if (sortBy) params.set('sortBy', sortBy);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export const api = {
  // --- auth -----------------------------------------------------------
  async signup({ email, password, role = 'attendee', name }) {
    return request('POST', '/api/auth/signup', {
      auth: false,
      body: { email, password, role, name },
    });
  },

  async login({ email, password }) {
    return request('POST', '/api/auth/login', { auth: false, body: { email, password } });
  },

  async me() {
    const { user } = await request('GET', '/api/auth/me');
    return user;
  },

  // --- events ---------------------------------------------------------
  async listEvents(criteria = {}) {
    const { events } = await request('GET', `/api/events${toQueryString(criteria)}`, { auth: false });
    return events;
  },

  async getEvent(id) {
    // Sent with the token when there is one, so an organizer can open their own
    // draft. An anonymous visitor simply gets 404 for the same URL.
    return request('GET', `/api/events/${encodeURIComponent(id)}`);
  },

  async listMyEvents() {
    const { events } = await request('GET', '/api/events/mine');
    return events;
  },

  async createEvent({ title, city, venue, startsAt }) {
    return request('POST', '/api/events', { body: { title, city, venue, startsAt } });
  },

  async addTier(eventId, { name, priceCents, capacity }) {
    return request('POST', `/api/events/${encodeURIComponent(eventId)}/tiers`, {
      body: { name, priceCents, capacity },
    });
  },

  async publishEvent(eventId) {
    return request('POST', `/api/events/${encodeURIComponent(eventId)}/publish`);
  },

  async unpublishEvent(eventId) {
    return request('POST', `/api/events/${encodeURIComponent(eventId)}/unpublish`);
  },

  // --- bookings -------------------------------------------------------
  async createBooking({ tierId, quantity }) {
    return request('POST', '/api/bookings', { body: { tierId, quantity } });
  },

  async listMyBookings() {
    const { bookings } = await request('GET', '/api/bookings');
    return bookings;
  },

  async getBooking(reference) {
    return request('GET', `/api/bookings/${encodeURIComponent(reference)}`);
  },

  async pay(reference, { cardNumber }) {
    return request('POST', `/api/bookings/${encodeURIComponent(reference)}/pay`, {
      body: { cardNumber },
    });
  },

  async cancel(reference) {
    return request('POST', `/api/bookings/${encodeURIComponent(reference)}/cancel`);
  },

  // What a cancel would give back. Shown before the attendee confirms, so a
  // surprise at the end is impossible. The server recomputes on cancel; this is
  // a preview, never the amount actually used.
  async refundPreview(reference) {
    return request('GET', `/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
  },

  // --- check-in -------------------------------------------------------
  async checkin({ code, eventId }) {
    return request('POST', '/api/checkin', { body: { code, eventId } });
  },

  // --- waitlist -------------------------------------------------------
  async joinWaitlist({ tierId, quantity = 1 }) {
    return request('POST', '/api/waitlist', { body: { tierId, quantity } });
  },

  async getWaitlist(tierId) {
    return request('GET', `/api/tiers/${encodeURIComponent(tierId)}/waitlist`);
  },

  async acceptOffer(tierId) {
    return request('POST', `/api/tiers/${encodeURIComponent(tierId)}/waitlist/accept`);
  },
};

// The number that declines with the mock gateway. Kept for the hint text.
export const DECLINE_CARD = '4000000000000002';
