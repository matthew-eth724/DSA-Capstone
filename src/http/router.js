// A very small router: a method, a path pattern with :params, and a handler.
//
// It knows nothing about HTTP objects. It matches a request line against the
// routes it holds and hands back the handler plus the extracted params. That
// keeps it testable without opening a socket.

export function createRouter() {
  return { routes: [] };
}

// ':id' matches one path segment. Everything else must match exactly.
function matchPath(pattern, path) {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;

  const params = {};
  for (let i = 0; i < patternParts.length; i += 1) {
    const expected = patternParts[i];
    const actual = pathParts[i];
    if (expected.startsWith(':')) {
      if (actual === '') return null;
      params[expected.slice(1)] = decodeURIComponent(actual);
    } else if (expected !== actual) {
      return null;
    }
  }
  return params;
}

function add(router, method, pattern, handler) {
  if (typeof handler !== 'function') {
    throw new TypeError(`Handler for ${method} ${pattern} must be a function`);
  }
  if (typeof pattern !== 'string' || !pattern.startsWith('/')) {
    throw new TypeError(`Route path must start with "/": ${pattern}`);
  }
  router.routes.push({ method: method.toUpperCase(), pattern, handler });
  return router;
}

export function get(router, pattern, handler) {
  return add(router, 'GET', pattern, handler);
}

export function post(router, pattern, handler) {
  return add(router, 'POST', pattern, handler);
}

// Returns { handler, params } when a route matches, or null when none does.
// A path that matches but with the wrong method is reported separately, so the
// server can answer 405 instead of pretending the route does not exist.
export function match(router, method, rawPath) {
  const path = rawPath.split('?')[0];
  let pathMatched = false;

  for (const route of router.routes) {
    const params = matchPath(route.pattern, path);
    if (params === null) continue;
    pathMatched = true;
    if (route.method === method.toUpperCase()) {
      return { handler: route.handler, params };
    }
  }

  if (pathMatched) return { methodNotAllowed: true };
  return null;
}
