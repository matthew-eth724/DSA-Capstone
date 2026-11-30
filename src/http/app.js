// The HTTP app: node:http only, no framework.
//
// Responsibilities are deliberately small. It parses the request, asks the
// router who should handle it, sends the response, and turns every error into
// the one JSON shape. It never decides business rules.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DomainError } from '../domain/errors.js';
import { createRouter, get, match } from './router.js';
import { SECURITY_HEADERS, withSecurityHeaders } from './securityHeaders.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');

// Every error response looks the same, so the client has one thing to parse.
function errorBody(code, message, details) {
  const error = { code, message };
  if (details && Object.keys(details).length > 0) error.details = details;
  return { error };
}

export function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

export function sendError(res, status, code, message, details) {
  sendJson(res, status, errorBody(code, message, details));
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  // The vendored QR encoder ships as .mjs. Without this the browser refuses it:
  // a module script must be served with a JavaScript MIME type, and the fallback
  // of application/octet-stream makes the import fail with a confusing error.
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Resolves a URL path to a file inside PUBLIC_DIR, or null when it must be
// refused. Split out from serveStatic so the containment rule can be tested
// directly: going through fetch() normalises '..' before sending, which would
// let a broken check look correct.
export function resolvePublicPath(urlPath) {
  // decodeURIComponent first, then resolve: otherwise a %2e%2e%2f sequence
  // would only become ".." after the check had already passed.
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  // A NUL byte can truncate a path on some platforms, so refuse it outright.
  if (decoded.includes('\0')) return null;

  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relative);

  // The containment check. Comparing with the separator appended matters:
  // without it, a sibling folder starting with "public" (e.g. "public-secret")
  // would pass a plain startsWith test.
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function serveStatic(res, urlPath) {
  // 404, not 403: telling the client "that file exists but is not public"
  // leaks the layout of the server.
  const resolved = resolvePublicPath(urlPath);
  if (resolved === null) {
    const refusedByDecode = !urlPath.includes('\0');
    sendError(res, 404, 'NOT_FOUND', 'Not found');
    return true;
  }

  try {
    const body = await readFile(resolved);
    const type = CONTENT_TYPES[path.extname(resolved).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'content-length': body.length });
    res.end(body);
    return true;
  } catch {
    // A missing file falls through to the caller's 404.
    return false;
  }
}

async function readJsonBody(req) {
  // A body limit, because an unbounded read is a trivial way to exhaust memory.
  const MAX_BYTES = 1024 * 1024;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) {
      throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body is too large');
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    // Bad JSON is the client's mistake, so it gets a 400 with a stable code.
    throw new DomainError('BAD_JSON', 'Request body is not valid JSON');
  }
}

const STATUS_BY_CODE = {
  VALIDATION: 400,
  BAD_JSON: 400,
  BAD_REQUEST: 400,
  // Not signed in, or the token is missing, edited or expired. 401 always means
  // "prove who you are again", so a client can act on it.
  UNAUTHENTICATED: 401,
  // Signed in, but not allowed. 403 means "I know who you are; the answer is no".
  // Conflating these with 400 hides a real bug behind a validation error.
  FORBIDDEN: 403,
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  NOT_FOUND: 404,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  NOT_SOLD_OUT: 409,
  PAYMENT_DECLINED: 402,
  INVALID: 400,
  WRONG_EVENT: 409,
  DUPLICATE: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  METHOD_NOT_ALLOWED: 405,
};

// One place maps a DomainError code to a status, so route handlers never
// hard-code HTTP numbers.
export function statusForCode(code) {
  return STATUS_BY_CODE[code] ?? 500;
}

export function createApp({ routers = [], logger = console, securityHeaders = SECURITY_HEADERS } = {}) {
  const router = createRouter();
  get(router, '/health', (_req, res) => {
    sendJson(res, 200, { status: 'ok' });
  });
  for (const register of routers) register(router);

  return async function handle(req, res) {
    // Wrap writeHead once, here, rather than adding headers at each call site.
    // A response written somewhere that forgot the headers is exactly how a
    // security header quietly stops applying to one route.
    const originalWriteHead = res.writeHead.bind(res);
    res.writeHead = (status, headers = {}) => {
      const [nextStatus, nextHeaders] = withSecurityHeaders(status, headers);
      return originalWriteHead(nextStatus, { ...nextHeaders, ...securityHeaders });
    };

    const urlPath = req.url ?? '/';
    const method = req.method ?? 'GET';

    try {
      const found = match(router, method, urlPath);

      if (found && found.methodNotAllowed) {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', `${method} is not allowed on this path`);
        return;
      }

      if (found) {
        req.params = found.params;
        // Query string split here, once, so every handler sees the same shape
        // instead of each parsing req.url itself.
        req.query = Object.fromEntries(new URL(urlPath, 'http://localhost').searchParams);
        if (method !== 'GET' && method !== 'HEAD') {
          req.body = await readJsonBody(req);
        }
        await found.handler(req, res);
        return;
      }

      // No API route matched: try a static file, then give up with a JSON 404.
      const isApiPath = urlPath === '/api' || urlPath.startsWith('/api/');
      if (!isApiPath && (method === 'GET' || method === 'HEAD')) {
        const served = await serveStatic(res, urlPath.split('?')[0]);
        if (served) return;
      }

      sendError(res, 404, 'NOT_FOUND', 'Not found');
    } catch (error) {
      if (error instanceof DomainError) {
        sendError(res, statusForCode(error.code), error.code, error.message, error.details);
        return;
      }

      // Anything unexpected is logged here and answered with a bare 500. The
      // stack trace never reaches the client: it can contain file paths and
      // internals, and it is not the client's business.
      logger.error('Unhandled error while serving', method, urlPath, error);
      sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong');
    }
  };
}

export function createHttpServer(options) {
  return createServer(createApp(options));
}

export { PUBLIC_DIR };
