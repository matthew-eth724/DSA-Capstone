// Signup, login and "who am I".
//
// Two deliberate choices that look odd until you know why:
//
//   1. A wrong password and an unknown email give the SAME error. Different
//      messages would let anyone check whether an address is registered.
//   2. Login runs a hash comparison even when the email is unknown, so the
//      response takes the same time either way. Without that, "fast reply" means
//      "no such user" and timing alone reveals the same thing.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import {
  assertPasswordAcceptable,
  hashPassword,
  verifyPassword,
} from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Used to spend the same time as a real verification when no user was found.
const DECOY = {
  salt: '0123456789abcdef0123456789abcdef',
  hash: '00'.repeat(64),
};

function normaliseEmail(value) {
  if (typeof value !== 'string' || !EMAIL_PATTERN.test(value.trim())) {
    throw new DomainError('VALIDATION', 'A valid email address is required');
  }
  return value.trim().toLowerCase();
}

// The only shape a user is ever sent or logged in. No salt, no hash.
function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name ?? null,
    role: user.role,
  };
}

export function createAuthService({ repository, secret, ttlSeconds }) {
  return {
    async signup({ email, password, name = null, role = 'attendee' }) {
      const cleanEmail = normaliseEmail(email);

      if (!ROLES.has(role)) {
        throw new DomainError('VALIDATION', `role must be one of ${[...ROLES].join(', ')}`);
      }
      assertPasswordAcceptable(password);

      const existing = await repository.findUserByEmail(cleanEmail);
      if (existing) {
        throw new DomainError('EMAIL_TAKEN', 'That email is already registered');
      }

      const { salt, hash } = await hashPassword(password);
      const user = {
        id: newId(),
        email: cleanEmail,
        name: name === null ? null : String(name).trim(),
        role,
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: new Date().toISOString(),
      };

      try {
        await repository.insertUser(user);
      } catch (error) {
        // The UNIQUE index is the real guard: two signups at the same instant
        // both pass the check above, and the database settles it.
        if (/UNIQUE/i.test(error.message ?? '')) {
          throw new DomainError('EMAIL_TAKEN', 'That email is already registered');
        }
        throw error;
      }

      const { token, expiresAt } = signToken(
        { sub: user.id, role: user.role },
        { secret, ttlSeconds },
      );

      return { token, expiresAt, user: publicUser(user) };
    },

    async login({ email, password }) {
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const user = cleanEmail === '' ? null : await repository.findUserByEmail(cleanEmail);

      // Always verify something, so an unknown email and a wrong password take
      // the same time.
      //
      // The stored fields are passwordSalt/passwordHash, but verifyPassword takes
      // { salt, hash }. Passing the user object straight through silently
      // verified against undefined and rejected every login — the shape has to be
      // mapped explicitly, not assumed.
      const stored = user
        ? { salt: user.passwordSalt, hash: user.passwordHash }
        : DECOY;
      const matches = await verifyPassword(
        typeof password === 'string' ? password : '',
        stored,
      );

      if (!user || !matches) {
        throw new DomainError('INVALID_CREDENTIALS', 'Email or password is incorrect');
      }

      const { token, expiresAt } = signToken(
        { sub: user.id, role: user.role },
        { secret, ttlSeconds },
      );

      return { token, expiresAt, user: publicUser(user) };
    },

    async me(userId) {
      const user = await repository.findUserById(userId);
      if (!user) throw new DomainError('UNAUTHENTICATED', 'Not signed in');
      return publicUser(user);
    },
  };
}

export { publicUser };
