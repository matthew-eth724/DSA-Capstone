// Search, filter and sort for event summaries.
//
// Everything here is a pure function: summaries in, a NEW list out. Nothing
// reads the clock, the store, or a file, and the input list is never modified.
// That is what makes these cheap to test and safe to reuse from the API later.

import { DomainError } from './errors.js';
import { mergeSort, compareStrings } from './sorting.js';

const SORT_OPTIONS = new Set(['date', 'price', 'availability']);

function requireMaxPrice(value) {
  if (value === undefined || value === null) return undefined;
  // Money is whole cents. 5000.5 is not a price, it is a bug.
  if (!Number.isInteger(value) || value < 0) {
    throw new DomainError('VALIDATION', 'maxPriceCents must be a whole number of at least 0');
  }
  return value;
}

// Accepts 'YYYY-MM-DD' or a full ISO timestamp and returns epoch millis.
// A date-only value means midnight at the START of that day.
function parseDateBound(value, field, { endOfDay }) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} must be a date string`);
  }

  const trimmed = value.trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);

  // Date.parse rolls impossible dates forward: '2026-02-31' becomes 3 March.
  // That silently turns a typo into a different filter, so date-only values are
  // rebuilt and compared back to what was asked for.
  if (dateOnly) {
    const [year, month, day] = trimmed.split('-').map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    const roundTrips = utc.getUTCFullYear() === year
      && utc.getUTCMonth() === month - 1
      && utc.getUTCDate() === day;
    if (!roundTrips) {
      throw new DomainError('VALIDATION', `${field} must be a real date`);
    }
  }

  const ms = Date.parse(dateOnly ? `${trimmed}T00:00:00.000Z` : trimmed);
  if (Number.isNaN(ms)) {
    throw new DomainError('VALIDATION', `${field} must be a real date`);
  }
  // A date-only 'to' has to cover the whole day, so it runs to the last
  // millisecond of it. Otherwise a 5 PM event on 2026-12-05 would be excluded
  // by a filter "up to 2026-12-05", which is not what anyone means.
  const DAY_MS = 24 * 60 * 60 * 1000;
  return dateOnly && endOfDay ? ms + DAY_MS - 1 : ms;
}

function normalizeText(value, field) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION', `${field} must be text`);
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function matchesQuery(summary, q) {
  if (q === undefined) return true;
  const needle = q.toLowerCase();
  return summary.title.toLowerCase().includes(needle)
    || String(summary.venue ?? '').toLowerCase().includes(needle);
}

function matchesCity(summary, city) {
  if (city === undefined) return true;
  return summary.city.toLowerCase() === city.toLowerCase();
}

function matchesDateRange(summary, fromMs, toMs) {
  const startsMs = Date.parse(summary.startsAt);
  if (Number.isNaN(startsMs)) return false;
  if (fromMs !== undefined && startsMs < fromMs) return false;
  if (toMs !== undefined && startsMs > toMs) return false;
  return true;
}

function matchesMaxPrice(summary, maxPriceCents) {
  if (maxPriceCents === undefined) return true;
  // A price filter is meaningless for an event with nothing to sell, so those
  // events drop out rather than sorting as "free".
  if (summary.cheapestPriceCents === null) return false;
  return summary.cheapestPriceCents <= maxPriceCents;
}

function matchesAvailability(summary, onlyAvailable) {
  if (!onlyAvailable) return true;
  return summary.seatsLeft > 0;
}

export function filterEvents(summaries, criteria = {}) {
  if (!Array.isArray(summaries)) {
    throw new DomainError('VALIDATION', 'events must be an array');
  }
  if (criteria === null || typeof criteria !== 'object') {
    throw new DomainError('VALIDATION', 'criteria must be an object');
  }

  // Validate every input up front, before filtering. Otherwise a bad `to` would
  // only throw if some event happened to reach the check.
  const q = normalizeText(criteria.q, 'q');
  const city = normalizeText(criteria.city, 'city');
  const maxPriceCents = requireMaxPrice(criteria.maxPriceCents);
  const fromMs = parseDateBound(criteria.from, 'from', { endOfDay: false });
  const toMs = parseDateBound(criteria.to, 'to', { endOfDay: true });
  const onlyAvailable = Boolean(criteria.onlyAvailable);

  const result = [];
  for (const summary of summaries) {
    if (!matchesQuery(summary, q)) continue;
    if (!matchesCity(summary, city)) continue;
    if (!matchesDateRange(summary, fromMs, toMs)) continue;
    if (!matchesMaxPrice(summary, maxPriceCents)) continue;
    if (!matchesAvailability(summary, onlyAvailable)) continue;
    result.push(summary);
  }
  return result;
}

// Tie-breaks are not decoration: without them the order of equal keys would
// depend on input order, and "the two events on the same day stay in title
// order" would pass or fail at random.
function compareByTitleThenId(a, b) {
  return compareStrings(a.title, b.title) || compareStrings(a.id, b.id);
}

function compareByDate(a, b) {
  const aMs = Date.parse(a.startsAt);
  const bMs = Date.parse(b.startsAt);
  const safeA = Number.isNaN(aMs) ? Number.POSITIVE_INFINITY : aMs;
  const safeB = Number.isNaN(bMs) ? Number.POSITIVE_INFINITY : bMs;
  if (safeA !== safeB) return safeA < safeB ? -1 : 1;
  return compareByTitleThenId(a, b);
}

function compareByPrice(a, b) {
  const aPrice = a.cheapestPriceCents;
  const bPrice = b.cheapestPriceCents;
  // An event with no tiers has no price, so it sorts last rather than joining
  // the free events at the top.
  if (aPrice === null && bPrice === null) return compareByTitleThenId(a, b);
  if (aPrice === null) return 1;
  if (bPrice === null) return -1;
  if (aPrice !== bPrice) return aPrice < bPrice ? -1 : 1;
  return compareByTitleThenId(a, b);
}

function compareByAvailability(a, b) {
  if (a.seatsLeft !== b.seatsLeft) return b.seatsLeft - a.seatsLeft; // most seats first
  return compareByTitleThenId(a, b);
}

const COMPARATORS = {
  date: compareByDate,
  price: compareByPrice,
  availability: compareByAvailability,
};

export function sortEvents(summaries, sortBy = 'date') {
  if (!Array.isArray(summaries)) {
    throw new DomainError('VALIDATION', 'events must be an array');
  }
  if (!SORT_OPTIONS.has(sortBy)) {
    throw new DomainError('VALIDATION', `sortBy must be one of ${[...SORT_OPTIONS].join(', ')}`);
  }
  return mergeSort(summaries, COMPARATORS[sortBy]);
}

export function searchEvents(summaries, criteria = {}, sortBy = 'date') {
  // Filter first, then sort: sorting fewer items is cheaper, and the sort is
  // O(n log n) while the filter is O(n).
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
