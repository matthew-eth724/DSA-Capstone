// Signed tokens, HS256, with node:crypto only.
//
// A signed token is readable by anyone — it is base64, not encryption. The
// signature is what proves it was not edited. So nothing secret goes in it.
//
// The `alg` check is not optional: if a verifier trusted the header, an attacker
// could send {"alg":"none"} and drop the signature entirely. We only ever accept
// HS256, regardless of what the header claims.

import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

const DEFAULT_TTL_SECONDS = 60 * 60 * 8; // a working day
const MIN_SECRET_LENGTH = 32;

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function fromBase64url(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function sign(signingInput, secret) {
  return createHmac('sha256', secret).update(signingInput).digest('base64url');
}

export function loadSecret(env = process.env) {
  const secret = env.TOKEN_SECRET;

  if (!secret) {
    // A default secret would mean every deployment shares one, so the signature
    // would protect nothing. Refuse to run without one instead of being quiet.
    throw new Error('TOKEN_SECRET is not set. Set it to at least 32 random characters.');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`TOKEN_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  return secret;
}

// For development only: a fresh secret each run, so nothing is reused.
export function generateSecret() {
  return randomBytes(32).toString('hex');
}

export function signToken(payload, { secret, ttlSeconds = DEFAULT_TTL_SECONDS, now = () => Date.now() }) {
  const issuedAt = Math.floor(now() / 1000);
  const body = {
    ...payload,
    iat: issuedAt,
    exp: issuedAt + ttlSeconds,
  };

  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify(body));
  const signature = sign(`${header}.${claims}`, secret);

  return { token: `${header}.${claims}.${signature}`, expiresAt: body.exp };
}

export class TokenError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TokenError';
    this.code = code;
  }
}

// Returns the claims, or throws TokenError with a stable code.
// Every failure looks the same to the caller: UNAUTHENTICATED.
export function verifyToken(token, { secret, now = () => Date.now() }) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new TokenError('UNAUTHENTICATED', 'Missing token');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new TokenError('UNAUTHENTICATED', 'Malformed token');
  }
  const [headerPart, claimsPart, signaturePart] = parts;

  let header;
  try {
    header = JSON.parse(fromBase64url(headerPart));
  } catch {
    throw new TokenError('UNAUTHENTICATED', 'Malformed token header');
  }

  // Refusing anything but HS256 closes the "alg: none" and RS256 confusion
  // attacks: the header is attacker-controlled, so it cannot be trusted.
  if (header?.alg !== 'HS256') {
    throw new TokenError('UNAUTHENTICATED', 'Unsupported token algorithm');
  }

  const expected = sign(`${headerPart}.${claimsPart}`, secret);
  const given = Buffer.from(signaturePart);
  const wanted = Buffer.from(expected);

  // Compare in constant time so the response time does not reveal how much of
  // the signature was correct.
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw new TokenError('UNAUTHENTICATED', 'Bad signature');
  }

  let claims;
  try {
    claims = JSON.parse(fromBase64url(claimsPart));
  } catch {
    throw new TokenError('UNAUTHENTICATED', 'Malformed token payload');
  }

  const nowSeconds = Math.floor(now() / 1000);
  if (typeof claims?.exp !== 'number' || claims.exp <= nowSeconds) {
    throw new TokenError('UNAUTHENTICATED', 'Token expired');
  }

  return claims;
}

// Pulls the token out of `Authorization: Bearer <token>`.
export function readBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
