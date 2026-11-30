// Password hashing.
//
// scrypt is deliberately slow, which is the point: it makes guessing expensive.
// A plain SHA-256 would let an attacker try billions of guesses per second.
//
// Three rules that matter more than the algorithm choice:
//   1. A random salt per password, so two people with the same password get
//      different hashes and one rainbow table cannot cover both.
//   2. Constant-time comparison, so the time taken to compare does not leak how
//      many leading characters were right.
//   3. The plain password is never stored, logged, or returned anywhere.

import {
  scrypt as scryptCallback,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import { DomainError } from '../domain/errors.js';

const scrypt = promisify(scryptCallback);

// 16 bytes of salt, 64 bytes of derived key. N is the work factor; raised from
// the default 16384 to 32768 so a single guess costs more.
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const COST = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const MIN_PASSWORD_LENGTH = 8;

export async function hashPassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('hashPassword needs a string');
  }
  const salt = randomBytes(SALT_BYTES).toString('hex');
  const derived = await scrypt(password, salt, KEY_BYTES, COST);
  return { salt, hash: derived.toString('hex') };
}

// Returns true only for an exact match. Never throws on bad input: a malformed
// stored hash is treated as "does not match", not as a crash.
export async function verifyPassword(password, { salt, hash } = {}) {
  if (typeof password !== 'string') return false;
  if (typeof salt !== 'string' || typeof hash !== 'string') return false;

  let stored;
  try {
    stored = Buffer.from(hash, 'hex');
  } catch {
    return false;
  }
  if (stored.length !== KEY_BYTES) return false;

  const derived = await scrypt(password, salt, KEY_BYTES, COST);

  // timingSafeEqual throws if the lengths differ, so they are checked first.
  if (derived.length !== stored.length) return false;
  return timingSafeEqual(derived, stored);
}

export function assertPasswordAcceptable(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    // A DomainError, not a plain Error: the app maps a DomainError code to a
    // status, and anything else becomes a 500. A too-short password is the
    // caller's mistake, so it must not look like a server fault.
    throw new DomainError(
      'VALIDATION',
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    );
  }
}
