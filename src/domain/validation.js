// Input rules shared by the in-memory core and the services.
//
// These were private helpers inside inventory.js. Build 4 needs the same rules
// in the services, and copying them would mean two places to keep in step —
// so they live here and both sides import them.

import { DomainError } from './errors.js';

export const MAX_TICKETS_PER_BOOKING = 10;

export function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export function requireWholeNumber(value, field, min) {
  if (!Number.isInteger(value) || value < min) {
    throw new DomainError('VALIDATION', `${field} must be a whole number of at least ${min}`);
  }
  return value;
}

export function requireQuantity(value, { min = 1, max = MAX_TICKETS_PER_BOOKING } = {}) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new DomainError('VALIDATION', `quantity must be between ${min} and ${max}`);
  }
  return value;
}

export function requireDate(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return date.toISOString();
}
