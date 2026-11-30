import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { buildApp } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { signToken, verifyToken, TokenError } from '../src/lib/token.js';
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from '../src/lib/password.js';

const SECRET = 'test-secret-that-is-at-least-32-characters-long';
const PASSWORD = 'correct horse battery';

let server;
let base;
let repository;

async function call(method, path, { token, body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.authorization = `Bearer ${token}`;
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  let json;
  try { json = text === '' ? null : JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text };
}

let emailCounter = 0;
const email = () => `user${emailCounter += 1}-${Math.random().toString(36).slice(2)}@example.test`;

async function signup(role = 'attendee') {
  const res = await call('POST', '/api/auth/signup', {
    body: { email: email(), password: PASSWORD, role },
  });
  return res;
}

before(async () => {
  repository = createMemoryRepository();
  const app = buildApp({ repository, logger: { error: () => {} }, secret: SECRET });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await repository.reset();
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// --- S01 --------------------------------------------------------------------
describe('S01: sign up', () => {
  it('creates an attendee, returns a token, and never returns the password', async () => {
    const res = await signup('attendee');

    assert.equal(res.status, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'attendee');
    assert.ok(res.body.user.id);

    // The password must not appear anywhere in the response, in any form.
    assert.ok(!res.text.includes(PASSWORD), 'response leaked the password');
    assert.ok(!res.body.user.passwordHash);
    assert.ok(!res.body.user.passwordSalt);
    assert.ok(!Object.hasOwn(res.body.user, 'password'));
  });

  it('stores only a hash and a salt', async () => {
    const created = await signup();
    const stored = await repository.findUserById(created.body.user.id);

    assert.ok(stored.passwordHash);
    assert.ok(stored.passwordSalt);
    assert.notEqual(stored.passwordHash, PASSWORD);
    assert.ok(!JSON.stringify(stored).includes(PASSWORD), 'the raw password was stored');
    assert.ok(await verifyPassword(PASSWORD, { salt: stored.passwordSalt, hash: stored.passwordHash }));
  });

  it('rejects a password shorter than the minimum', async () => {
    const res = await call('POST', '/api/auth/signup', {
      body: { email: email(), password: 'a'.repeat(MIN_PASSWORD_LENGTH - 1) },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION');
  });

  it('rejects an email that is already registered with EMAIL_TAKEN', async () => {
    const address = email();
    const first = await call('POST', '/api/auth/signup', { body: { email: address, password: PASSWORD } });
    assert.equal(first.status, 201);

    const second = await call('POST', '/api/auth/signup', { body: { email: address.toUpperCase(), password: PASSWORD } });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'EMAIL_TAKEN');
  });

  it('rejects an unknown role', async () => {
    const res = await call('POST', '/api/auth/signup', {
      body: { email: email(), password: PASSWORD, role: 'admin' },
    });
    assert.equal(res.body.error.code, 'VALIDATION');
  });
});

describe('S01: log in', () => {
  it('returns a token for correct credentials', async () => {
    const address = email();
    await call('POST', '/api/auth/signup', { body: { email: address, password: PASSWORD } });

    const res = await call('POST', '/api/auth/login', { body: { email: address, password: PASSWORD } });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, address);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const address = email();
    await call('POST', '/api/auth/signup', { body: { email: address, password: PASSWORD } });

    const wrongPassword = await call('POST', '/api/auth/login', {
      body: { email: address, password: 'not the password' },
    });
    const unknownEmail = await call('POST', '/api/auth/login', {
      body: { email: email(), password: PASSWORD },
    });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(unknownEmail.body.error.code, 'INVALID_CREDENTIALS');
    // Identical wording: saying more would let anyone test whether an email exists.
    assert.equal(wrongPassword.body.error.message, unknownEmail.body.error.message);
  });

  it('answers a signed-in user their own details', async () => {
    const created = await signup();
    const res = await call('GET', '/api/auth/me', { token: created.body.token });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.id, created.body.user.id);
  });
});

describe('S01: tokens', () => {
  it('refuses a protected request with no token', async () => {
    const res = await call('GET', '/api/auth/me');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });

  it('refuses a token that has been edited', async () => {
    const created = await signup();
    const [header, claims, signature] = created.body.token.split('.');
    // Flip one character of the signature.
    const broken = `${header}.${claims}.${signature.slice(0, -1)}${signature.at(-1) === 'A' ? 'B' : 'A'}`;

    const res = await call('GET', '/api/auth/me', { token: broken });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });

  it('refuses a token whose payload was edited', async () => {
    const created = await signup('attendee');
    const [header, , signature] = created.body.token.split('.');
    // Try to promote the attendee to organizer by rewriting the claims.
    const forged = Buffer.from(JSON.stringify({
      sub: created.body.user.id, role: 'organizer', iat: 0, exp: 9999999999,
    })).toString('base64url');

    const res = await call('POST', '/api/events', {
      token: `${header}.${forged}.${signature}`,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });

  it('refuses an expired token', async () => {
    const created = await signup();
    // A token that expired an hour ago, signed with the real secret.
    const { token } = signToken(
      { sub: created.body.user.id, role: 'attendee' },
      { secret: SECRET, ttlSeconds: -3600 },
    );

    const res = await call('GET', '/api/auth/me', { token });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });

  it('refuses a token that says alg is none', async () => {
    // A verifier that trusted the header would accept this unsigned token. The
    // signature is well-formed (an empty string is still a string), so the only
    // thing standing between this and a forged organizer is the alg check.
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({ sub: 'someone', role: 'organizer', exp: 9999999999 })).toString('base64url');

    const res = await call('GET', '/api/auth/me', { token: `${header}.${claims}.` });
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });

  it('refuses an alg-none token even when the signature would verify', async () => {
    // The decisive case: a correctly signed token whose HEADER claims alg: none.
    // An implementation that only checks "is the signature valid?" accepts this;
    // only one that refuses every alg but HS256 rejects it.
    //
    // The assertion is on `verifyToken` directly, not on an HTTP status. Through
    // the API this forgery still ends at 401 (because the user does not exist),
    // so an HTTP-level check would pass whether or not the alg check was present.
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const claimsPart = Buffer.from(JSON.stringify({
      sub: 'someone', role: 'organizer', iat: 1, exp: 9999999999,
    })).toString('base64url');
    const { createHmac } = await import('node:crypto');
    const goodSignature = createHmac('sha256', SECRET)
      .update(`${header}.${claimsPart}`)
      .digest('base64url');

    const forged = `${header}.${claimsPart}.${goodSignature}`;

    assert.throws(
      () => verifyToken(forged, { secret: SECRET }),
      (error) => error instanceof TokenError && error.code === 'UNAUTHENTICATED',
      'an alg-none token must be refused whatever its signature',
    );

    const res = await call('GET', '/api/auth/me', { token: forged });
    assert.equal(res.status, 401);
  });
});

describe('S01: password hashing and token signing', () => {
  it('gives two identical passwords different hashes', async () => {
    const a = await hashPassword(PASSWORD);
    const b = await hashPassword(PASSWORD);
    assert.notEqual(a.hash, b.hash, 'a salt per password should differ');
    assert.notEqual(a.salt, b.salt);
    assert.ok(await verifyPassword(PASSWORD, a));
    assert.ok(await verifyPassword(PASSWORD, b));
  });

  it('rejects a wrong password and a malformed stored hash', async () => {
    const { salt, hash } = await hashPassword(PASSWORD);
    assert.equal(await verifyPassword('wrong', { salt, hash }), false);
    assert.equal(await verifyPassword(PASSWORD, { salt, hash: 'not-hex' }), false);
    assert.equal(await verifyPassword(PASSWORD, {}), false);
  });

  it('round-trips a token and rejects a tampered one', () => {
    const { token } = signToken({ sub: 'u1', role: 'attendee' }, { secret: SECRET });
    const claims = verifyToken(token, { secret: SECRET });
    assert.equal(claims.sub, 'u1');
    assert.equal(claims.role, 'attendee');
    assert.ok(claims.exp > claims.iat);

    assert.throws(
      () => verifyToken(token, { secret: 'a-different-secret-also-32-chars-long' }),
      (error) => error instanceof TokenError && error.code === 'UNAUTHENTICATED',
    );
  });

  it('rejects a token with the wrong number of parts', () => {
    for (const bad of ['', 'one', 'one.two', 'a.b.c.d']) {
      assert.throws(() => verifyToken(bad, { secret: SECRET }), (e) => e.code === 'UNAUTHENTICATED');
    }
  });
});

// --- S13 --------------------------------------------------------------------
describe('S13: one attendee cannot read another attendee\'s booking', () => {
  async function bookAs(token) {
    const organizer = await signup('organizer');
    const event = await call('POST', '/api/events', {
      token: organizer.body.token,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    const tier = await call('POST', `/api/events/${event.body.id}/tiers`, {
      token: organizer.body.token,
      body: { name: 'General', priceCents: 100_000, capacity: 5 },
    });
    await call('POST', `/api/events/${event.body.id}/publish`, { token: organizer.body.token });

    const booking = await call('POST', '/api/bookings', {
      token,
      body: { tierId: tier.body.id, quantity: 1 },
    });
    return booking.body;
  }

  it('answers NOT_FOUND when B asks for A\'s booking', async () => {
    const a = await signup();
    const b = await signup();
    const booking = await bookAs(a.body.token);

    const res = await call('GET', `/api/bookings/${booking.reference}`, { token: b.body.token });
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  it('lists only the caller\'s own bookings', async () => {
    const a = await signup();
    const b = await signup();
    await bookAs(a.body.token);
    await bookAs(b.body.token);

    const aList = await call('GET', '/api/bookings', { token: a.body.token });
    assert.equal(aList.body.bookings.length, 1);
    assert.equal(aList.body.bookings[0].userId, a.body.user.id);
  });

  it('refuses to cancel someone else\'s booking', async () => {
    const a = await signup();
    const b = await signup();
    const booking = await bookAs(a.body.token);

    const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { token: b.body.token });
    assert.equal(res.status, 404);
  });

  it('refuses to edit another organizer\'s event with FORBIDDEN', async () => {
    const organizerA = await signup('organizer');
    const organizerB = await signup('organizer');

    const event = await call('POST', '/api/events', {
      token: organizerA.body.token,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });

    for (const path of [
      `/api/events/${event.body.id}/tiers`,
      `/api/events/${event.body.id}/publish`,
      `/api/events/${event.body.id}/unpublish`,
    ]) {
      const res = await call('POST', path, {
        token: organizerB.body.token,
        body: { name: 'G', priceCents: 100, capacity: 1 },
      });
      assert.equal(res.status, 403, `${path} should be FORBIDDEN`);
      assert.equal(res.body.error.code, 'FORBIDDEN');
    }
  });

  it('refuses an attendee creating an event with FORBIDDEN, not UNAUTHENTICATED', async () => {
    const attendee = await signup('attendee');
    const res = await call('POST', '/api/events', {
      token: attendee.body.token,
      body: { title: 'T', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });
    // The token is valid. The role is not. Saying 401 would send the client to
    // sign in again, which cannot help.
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  it('hides a draft from everyone but its owner', async () => {
    const organizerA = await signup('organizer');
    const organizerB = await signup('organizer');

    const event = await call('POST', '/api/events', {
      token: organizerA.body.token,
      body: { title: 'Secret draft', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
    });

    const asOwner = await call('GET', `/api/events/${event.body.id}`, { token: organizerA.body.token });
    assert.equal(asOwner.status, 200);

    const asOther = await call('GET', `/api/events/${event.body.id}`, { token: organizerB.body.token });
    assert.equal(asOther.status, 404);

    const asVisitor = await call('GET', `/api/events/${event.body.id}`);
    assert.equal(asVisitor.status, 404);
  });
});

// --- S02 to S04 on the server -------------------------------------------------
describe('S02-S04: organizer flows still work with a real token', () => {
  it('creates, tiers, publishes and is then public', async () => {
    const organizer = await signup('organizer');
    const token = organizer.body.token;

    const event = await call('POST', '/api/events', {
      token,
      body: { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-05T17:00:00Z' },
    });
    assert.equal(event.status, 201);
    assert.equal(event.body.organizerId, organizer.body.user.id);

    await call('POST', `/api/events/${event.body.id}/tiers`, {
      token,
      body: { name: 'General', priceCents: 500_000, capacity: 3 },
    });
    await call('POST', `/api/events/${event.body.id}/publish`, { token });

    const publicList = await call('GET', '/api/events');
    assert.deepEqual(publicList.body.events.map((e) => e.id), [event.body.id]);

    const mine = await call('GET', '/api/events/mine', { token });
    assert.equal(mine.body.events.length, 1);
  });
});
