// Auth routes: signup, login, and "who am I".
//
// Nothing here decides a rule. The service does. This file parses, delegates,
// and picks a status.

import { post, get } from '../http/router.js';
import { sendJson, sendError } from '../http/app.js';
import { clientKey } from '../lib/rateLimit.js';

export function registerAuthRoutes({ authService, guards, loginLimiter }) {
  return (router) => {
    post(router, '/api/auth/signup', async (req, res) => {
      const result = await authService.signup(req.body ?? {});
      sendJson(res, 201, result);
    });

    post(router, '/api/auth/login', async (req, res) => {
      // Password guessing is the obvious attack on this endpoint, so it is
      // limited per address. The limit is per IP, not per email: limiting per
      // email would let anyone lock a real user out by guessing at their account.
      if (loginLimiter) {
        const limit = loginLimiter.check(clientKey(req));
        if (!limit.allowed) {
          res.setHeader?.('retry-after', String(limit.retryAfterSeconds));
          sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Try again shortly.', {
            retryAfterSeconds: limit.retryAfterSeconds,
          });
          return;
        }
      }

      const result = await authService.login(req.body ?? {});
      // A successful sign-in clears the count, so a person who mistyped twice
      // does not carry that with them for the rest of the window.
      loginLimiter?.reset(clientKey(req));
      sendJson(res, 200, result);
    });

    // The token identifies the caller; this just says who that turned out to be.
    get(router, '/api/auth/me', async (req, res) => {
      const claims = guards.requireUser(req);
      const user = await authService.me(claims.sub);
      sendJson(res, 200, { user });
    });

    return router;
  };
}
