// Security headers on every response.
//
// These are cheap and they close whole classes of bug that a small app can
// otherwise only fix by being careful:
//
//   Content-Security-Policy  the browser refuses to run anything it was not told
//                            about. `script-src 'self'` means an injected inline
//                            <script> cannot run, which turns most XSS into a
//                            broken page rather than a stolen session.
//   X-Content-Type-Options   stops the browser guessing a file is JavaScript when
//                            the server said text/plain.
//   Referrer-Policy          stops the address of one page leaking to another site.
//   X-Frame-Options          stops this page being framed by someone else, which
//                            is what clickjacking needs.
//
// There is no 'unsafe-inline' and no 'unsafe-eval'. That is deliberate: the pages
// already build DOM with textContent and load only their own modules, so the
// strict policy costs nothing. If a page ever needs an inline script, the answer
// is to move it into a file, not to loosen this.

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // Styles are in one external file. A strict policy here would also work, but
  // elements set inline styles from JavaScript, which style-src-attr allows only
  // with 'unsafe-inline'; keeping the rule on scripts is where the risk is.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

export const SECURITY_HEADERS = Object.freeze({
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  // Nothing here needs a camera, a microphone or a location.
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
});

// Applies the headers, preserving anything already set (the content type, for
// example). Takes the writeHead arguments and returns new ones.
export function withSecurityHeaders(status, headers = {}) {
  return [status, { ...headers, ...SECURITY_HEADERS }];
}

export { CONTENT_SECURITY_POLICY };
