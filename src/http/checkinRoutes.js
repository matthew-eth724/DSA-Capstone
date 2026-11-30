// Check-in routes. Staff only.

import { post } from '../http/router.js';
import { sendJson } from '../http/app.js';
import { clientKey } from '../lib/rateLimit.js';
import { DomainError } from '../domain/errors.js';

export function registerCheckinRoutes({ checkinService, guards, checkinLimiter }) {
  return (router) => {
    post(router, '/api/checkin', async (req, res) => {
      // Staff only. An attendee's token is valid, so the refusal is FORBIDDEN,
      // not UNAUTHENTICATED — signing in again would not help them.
      const claims = guards.requireRole(req, 'staff');

      // A ticket code is short, so guessing is plausible. Limited per address,
      // after the role check so a wrong-role caller cannot exhaust a real
      // staff member's allowance.
      if (checkinLimiter) {
        const limit = checkinLimiter.check(clientKey(req));
        if (!limit.allowed) {
          res.setHeader?.('retry-after', String(limit.retryAfterSeconds));
          throw new DomainError('RATE_LIMITED', 'Too many scans. Try again shortly.', {
            retryAfterSeconds: limit.retryAfterSeconds,
          });
        }
      }

      const result = await checkinService.scan({
        code: req.body?.code,
        staffId: claims.sub,
        eventId: req.body?.eventId ?? null,
      });

      sendJson(res, 200, result);
    });

    return router;
  };
}
