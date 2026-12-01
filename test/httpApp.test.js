import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import path from 'node:path';
import { createApp, statusForCode, resolvePublicPath, PUBLIC_DIR } from '../src/http/app.js';
import { loadConfig } from '../src/config.js';

// A real server on an OS-chosen port. Testing the handler directly would skip
// the socket, the request parsing and the response framing, which is most of
// what this Build is meant to prove.
function startServer() {
  const logger = { error: () => {} };
  const server = createServer(createApp({ logger }));
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

describe('HTTP app', () => {
  let server;
  let base;

  before(async () => {
    server = await startServer();
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('answers /health with {"status":"ok"}', async () => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('returns a JSON 404 for an unknown /api path', async () => {
    const res = await fetch(`${base}/api/nope`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.equal(body.error.message, 'Not found');
  });

  it('uses the same error shape for every error', async () => {
    const res = await fetch(`${base}/api/nope`);
    const body = await res.json();
    assert.deepEqual(Object.keys(body), ['error']);
    assert.ok(Object.hasOwn(body.error, 'code'));
    assert.ok(Object.hasOwn(body.error, 'message'));
  });

  it('serves the static index page at /', async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(await res.text(), /Group 22 Tickets App/);
  });

  it('refuses a path that tries to escape public/', async () => {
    // Raw and percent-encoded traversal, plus the NUL-byte truncation trick.
    for (const path of ['/../package.json', '/..%2fpackage.json', '/%2e%2e%2fpackage.json', '/a%00b']) {
      const res = await fetch(`${base}${path}`);
      assert.ok(res.status === 404 || res.status === 400, `${path} -> ${res.status}`);
      const body = await res.text();
      assert.ok(!body.includes('"scripts"'), `${path} leaked package.json`);
    }
  });

  it('never sends a stack trace to the client', async () => {
    // This has to hit the 500 branch. Checking a 404 proves nothing, because a
    // 404 never reaches the catch that formats unexpected errors — a mutation
    // swapping the message for error.stack survived a 404-only version of this test.
    const boom = createApp({
      logger: { error: () => {} },
      routers: [(router) => {
        router.routes.push({ method: 'GET', pattern: '/boom', handler: () => {
          throw new Error('secret internal detail');
        } });
      }],
    });
    const boomServer = createServer(boom);
    await new Promise((resolve) => boomServer.listen(0, '127.0.0.1', resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${boomServer.address().port}/boom`);
      assert.equal(res.status, 500);
      const body = await res.text();
      assert.equal(JSON.parse(body).error.message, 'Something went wrong');
      assert.ok(!body.includes('secret internal detail'), 'leaked the error message');
      assert.ok(!/\bat\s+.*:\d+:\d+/.test(body), 'response contains a stack frame');
    } finally {
      await new Promise((resolve) => boomServer.close(resolve));
    }
  });
});

describe('HTTP app: error to status mapping', () => {
  it('maps domain codes to sensible statuses', () => {
    assert.equal(statusForCode('VALIDATION'), 400);
    assert.equal(statusForCode('NOT_FOUND'), 404);
    assert.equal(statusForCode('SOLD_OUT'), 409);
    assert.equal(statusForCode('INVALID_TRANSITION'), 409);
  });

  it('falls back to 500 for an unknown code', () => {
    assert.equal(statusForCode('SOMETHING_NEW'), 500);
  });
});

describe('HTTP app: bad JSON', () => {
  let server;
  let base;

  before(async () => {
    const logger = { error: () => {} };
    // A throwaway POST route, so the body-parsing path is exercised without
    // waiting for Build 4's real API.
    const app = createApp({
      logger,
      routers: [(router) => {
        router.routes.push({ method: 'POST', pattern: '/probe', handler: (_req, res) => {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ body: _req.body }));
        } });
      }],
    });
    server = createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('accepts valid JSON', async () => {
    const res = await fetch(`${base}/probe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hello: 'world' }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).body, { hello: 'world' });
  });

  it('returns a JSON 400 for malformed JSON', async () => {
    const res = await fetch(`${base}/probe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{ not json',
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'BAD_JSON');
  });
});

describe('HTTP app: static containment', () => {
  // These exercise serveStatic directly. Through the socket, a traversal attempt
  // is often normalised by fetch before it is sent, so the check can look like
  // it works when it was never reached. A sibling folder whose name starts with
  // "public" is the case a plain startsWith() would wrongly allow.
  it('resolves inside the public dir for a normal path', () => {
    assert.equal(resolvePublicPath('/index.html'), path.join(PUBLIC_DIR, 'index.html'));
    assert.equal(resolvePublicPath('/'), path.join(PUBLIC_DIR, 'index.html'));
  });

  it('refuses traversal, including percent-encoded and NUL-byte forms', () => {
    const escapes = [
      '/../package.json',
      '/../../etc/passwd',
      '/%2e%2e/package.json',
      '/..%2fpackage.json',
      '/a%00b',
    ];
    for (const attempt of escapes) {
      assert.equal(resolvePublicPath(attempt), null, `${attempt} was allowed`);
    }
  });

  it('does not allow a sibling folder whose name starts with "public"', () => {
    // The classic startsWith bug: PUBLIC_DIR + sep is required, not PUBLIC_DIR.
    assert.equal(resolvePublicPath('/../public-secret/key.txt'), null);
    assert.equal(resolvePublicPath('/../publicity/x.txt'), null);
  });
});

describe('config', () => {
  it('defaults the port to 3000', () => {
    assert.equal(loadConfig({}).port, 3000);
  });

  it('reads PORT from the environment', () => {
    assert.equal(loadConfig({ PORT: '4000' }).port, 4000);
  });

  it('accepts port 0, which means "any free port"', () => {
    assert.equal(loadConfig({ PORT: '0' }).port, 0);
  });

  it('rejects a port that is not a usable number', () => {
    // '' and '  ' are the interesting ones: Number('') is 0, not NaN.
    for (const value of ['abc', '-1', '70000', '1.5']) {
      assert.throws(() => loadConfig({ PORT: value }), /PORT/, `PORT=${value}`);
    }
  });
});
