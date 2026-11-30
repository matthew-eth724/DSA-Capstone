// Auth routes: signup, login, and "who am I".
//
// Nothing here decides a rule. The service does. This file parses, delegates,
// and picks a status.

import { post, get } from '../http/router.js';
import { sendJson } from '../http/app.js';

export function registerAuthRoutes({ authService, guards }) {
  return (router) => {
    post(router, '/api/auth/signup', async (req, res) => {
      const result = await authService.signup(req.body ?? {});
      sendJson(res, 201, result);
    });

    post(router, '/api/auth/login', async (req, res) => {
      const result = await authService.login(req.body ?? {});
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
