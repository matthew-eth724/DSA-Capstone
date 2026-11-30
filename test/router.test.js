import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createRouter, get, post, match } from '../src/http/router.js';

describe('router: matching', () => {
  it('matches an exact path and method', () => {
    const router = createRouter();
    const handler = () => {};
    get(router, '/health', handler);

    assert.deepEqual(match(router, 'GET', '/health'), { handler, params: {} });
  });

  it('extracts :params', () => {
    const router = createRouter();
    get(router, '/api/events/:id', () => {});
    const found = match(router, 'GET', '/api/events/abc123');
    assert.deepEqual(found.params, { id: 'abc123' });
  });

  it('requires every segment to match', () => {
    const router = createRouter();
    get(router, '/api/events/:id', () => {});

    assert.equal(match(router, 'GET', '/api/events'), null, 'missing segment');
    assert.equal(match(router, 'GET', '/api/events/abc/extra'), null, 'extra segment');
    assert.equal(match(router, 'GET', '/api/tiers/abc'), null, 'wrong segment');
  });

  it('ignores the query string', () => {
    const router = createRouter();
    get(router, '/api/events', () => {});
    assert.ok(match(router, 'GET', '/api/events?city=Lagos&page=2'));
  });

  it('distinguishes methods', () => {
    const router = createRouter();
    const postHandler = () => {};
    post(router, '/api/events', postHandler);

    assert.equal(match(router, 'GET', '/api/events').methodNotAllowed, true);
    assert.equal(match(router, 'POST', '/api/events').handler, postHandler);
  });

  it('reports methodNotAllowed only when the path exists', () => {
    const router = createRouter();
    get(router, '/health', () => {});
    assert.equal(match(router, 'DELETE', '/nope'), null);
  });

  it('returns null when nothing matches', () => {
    const router = createRouter();
    assert.equal(match(router, 'GET', '/nothing'), null);
  });

  it('is case-sensitive on the path but not the method', () => {
    const router = createRouter();
    get(router, '/api/Events', () => {});
    assert.equal(match(router, 'GET', '/api/events'), null);
    assert.ok(match(router, 'get', '/api/Events'));
  });

  it('decodes a percent-encoded param', () => {
    const router = createRouter();
    get(router, '/api/events/:id', () => {});
    assert.deepEqual(match(router, 'GET', '/api/events/a%20b').params, { id: 'a b' });
  });
});

describe('router: rejecting bad registration', () => {
  it('refuses a handler that is not a function', () => {
    const router = createRouter();
    assert.throws(() => get(router, '/x', 'not a function'), TypeError);
  });

  it('refuses a path that does not start with a slash', () => {
    const router = createRouter();
    assert.throws(() => get(router, 'health', () => {}), TypeError);
  });
});
