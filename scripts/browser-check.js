#!/usr/bin/env node
// Drives the site in a real Chrome over the DevTools protocol, so the "Done when"
// items are checked the way a user would hit them, not by reading the code.
//
// No packages: it uses one websocket and the JSON CDP messages directly.
//
// Run with: node scripts/browser-check.js

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN || 'google-chrome';
// A free port, asked of the OS. The scripts used to pick randomly in a 400-wide
// range, and because they run back to back a Chrome still shutting down from the
// previous suite could hold the port — roughly one run in eight.
async function findFreePort() {
  const { createServer } = await import('node:net');
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
const PORT = await findFreePort();
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4799';

const CHROME_ARGS = [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-dev-shm-usage',
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=',
  'about:blank',
];

// --- minimal CDP client ----------------------------------------------------
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
    });
  }

  send(method, params = {}) {
    this.id += 1;
    const id = this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 10_000);
    });
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description
        ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }
}

async function connect() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      // The browser-level websocket only speaks browser commands. Page commands
      // need a target, so ask for one and connect to it instead.
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        ?? targets.find((t) => t.webSocketDebuggerUrl);
      if (!page) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      const ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('error', reject, { once: true });
      });
      return new Cdp(ws);
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error('Could not connect to Chrome');
}

// --- assertions ------------------------------------------------------------
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
}

async function waitFor(cdp, expression, { timeout = 5000, label = expression } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await cdp.eval(expression)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for: ${label}`);
}

// --- the checks ------------------------------------------------------------
async function run(cdp) {
  // 1. Browse
  await cdp.send('Page.navigate', { url: `${BASE}/events.html` });
  await waitFor(cdp, 'document.querySelectorAll(".card").length > 0', { label: 'event cards' });

  const titles = await cdp.eval('[...document.querySelectorAll(".card__title")].map(n => n.textContent)');
  check('home lists events', titles.length >= 3, titles.join(' | '));

  // 2. Filter by city
  await cdp.eval(`(() => {
    const sel = document.querySelector('#f-city');
    sel.value = 'Abuja';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 400));
  const cityFiltered = await cdp.eval('[...document.querySelectorAll(".card__title")].map(n => n.textContent)');

  // The old assertion was "exactly one result", which was true only while the seed
  // held three events. What the check means to test is that every card shown
  // genuinely belongs to Abuja, so the titles are compared against what the API
  // reports for that city. That stays true as the list grows and still fails if
  // the filter lets a non-Abuja event through.
  const abujaTitles = await cdp.eval(`(async () => {
    const res = await fetch('/api/events?city=Abuja');
    const { events } = await res.json();
    return events.map((e) => e.title);
  })()`);
  check('city filter narrows to Abuja',
    cityFiltered.length > 0
      && cityFiltered.length === abujaTitles.length
      && cityFiltered.every((t) => abujaTitles.includes(t)),
    cityFiltered.join(' | '));

  // 3. Search
  await cdp.eval(`(() => {
    const sel = document.querySelector('#f-city'); sel.value = '';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const q = document.querySelector('#f-q');
    q.value = 'JAZZ';
    q.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 400));
  const searched = await cdp.eval('[...document.querySelectorAll(".card__title")].map(n => n.textContent)');
  check('search is case-insensitive',
    searched.length > 0 && searched.every((t) => /jazz/i.test(t)), searched.join(' | '));

  // 4. Sort by price
  // Sort lives behind the "More filters" toggle now, so open it before reaching
  // for the control — the select is hidden, not removed.
  await cdp.eval(`(() => {
    const q = document.querySelector('#f-q'); q.value = '';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    const toggle = document.querySelector('.filters__toggle');
    if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  })()`);
  await new Promise((r) => setTimeout(r, 150));
  await cdp.eval(`(() => {
    const s = document.querySelector('#f-sort'); s.value = 'price';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 400));
  const prices = await cdp.eval(`[...document.querySelectorAll(".card__price")].map(n => n.textContent)`);
  const numeric = prices.map((p) => (p.includes('Free') ? 0 : Number(p.replace(/[^0-9]/g, ''))));
  check('sort by price is ascending', numeric.every((v, i) => i === 0 || numeric[i - 1] <= v),
    prices.join(' | '));

  // 5. Sold-out tier is marked and unbookable
  // Found by title, not by a hardcoded id: the data now comes from the database.
  const jazzHref = await cdp.eval(`(async () => {
    const res = await fetch('/api/events?q=Jazz');
    const { events } = await res.json();
    return events[0] ? '/event.html?id=' + encodeURIComponent(events[0].id) : null;
  })()`);
  check('the jazz event is reachable', Boolean(jazzHref), jazzHref ?? 'not found');
  if (jazzHref) {
    await cdp.send('Page.navigate', { url: `${BASE}${jazzHref}` });
    await waitFor(cdp, 'document.querySelectorAll(".tier").length > 0', { label: 'tiers' });

  const soldOutMarked = await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.tier')].find(r => r.textContent.includes('VIP'));
    return row ? row.textContent.includes('Sold out') : false;
  })()`);
  check('sold-out tier is marked "Sold out"', soldOutMarked);

  const soldOutDisabled = await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.tier')].find(r => r.textContent.includes('VIP'));
    const radio = row?.querySelector('input[type=radio]');
    return Boolean(radio && radio.disabled);
  })()`);
  check('sold-out tier radio is disabled (cannot be booked)', soldOutDisabled);
  }

  // 6. Quantity ceiling respects seats left
  const meetupHref = await cdp.eval(`(async () => {
    const res = await fetch('/api/events?q=Meetup');
    const { events } = await res.json();
    return events[0] ? '/event.html?id=' + encodeURIComponent(events[0].id) : null;
  })()`);
  check('the meetup event is reachable', Boolean(meetupHref), meetupHref ?? 'not found');
  if (meetupHref) {
    await cdp.send('Page.navigate', { url: `${BASE}${meetupHref}` });
    await waitFor(cdp, 'document.querySelectorAll(".tier").length > 0', { label: 'meetup tiers' });

  const oneSeatMax = await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.tier')].find(r => r.textContent.includes('Student'));
    row.querySelector('input[type=radio]').click();
    const sel = document.querySelector('#quantity');
    return { options: sel.options.length, last: sel.value };
  })()`);
  await new Promise((r) => setTimeout(r, 200));
  const studentMax = await cdp.eval('document.querySelectorAll("#quantity option").length');
  check('quantity capped by seats left (1 left -> max 1)', studentMax === 1, `options: ${studentMax}`);

  // 7. Booking shows a countdown
  // From Build 7 a booking needs a signed-in attendee, so sign up first.
  await cdp.eval(`(async () => {
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'ui-check-' + Date.now() + '@example.test',
        password: 'correct horse battery',
        role: 'attendee',
      }),
    });
    const body = await res.json();
    localStorage.setItem('ticketing.token', body.token);
    localStorage.setItem('ticketing.user', JSON.stringify(body.user));

    const eventId = new URLSearchParams(window.location.search).get('id');
    window.location.href = '/event.html?id=' + encodeURIComponent(eventId);
  })()`);
  // The reload drops the checkout, so re-open it on the fresh page.
  await waitFor(cdp, 'document.querySelectorAll(".tier").length > 0', { label: 'tiers after sign-in' });
  const countdownText = await cdp.eval(`(async () => {
    const row = [...document.querySelectorAll('.tier')].find(r => r.textContent.includes('General'));
    row.querySelector('input[type=radio]').click();
    await new Promise(r => setTimeout(r, 150));
    document.querySelector('.event__actions .button--primary').click();
    await new Promise(r => setTimeout(r, 400));
    const c = document.querySelector('.countdown');
    return { text: c?.textContent ?? null, visible: !document.querySelector('.checkout').hidden };
  })()`);
  check('checkout opens with a countdown', countdownText.visible && /^\d+:\d\d$/.test(countdownText.text ?? ''),
    `countdown: ${countdownText.text}`);
  }

  // 8. Declined card shows an error and allows a retry
  const declined = await cdp.eval(`(async () => {
    const input = document.querySelector('#card');
    input.value = '4000000000000002';
    document.querySelector('.checkout__form button[type=submit]').click();
    await new Promise(r => setTimeout(r, 500));
    const status = document.querySelector('.status').textContent;
    const payDisabled = document.querySelector('.checkout__form button[type=submit]').disabled;
    const checkoutOpen = !document.querySelector('.checkout').hidden;
    return { status, payDisabled, checkoutOpen };
  })()`);
  check('declined card shows an error', /declined/i.test(declined.status), declined.status);
  check('after a decline the user can try again',
    declined.checkoutOpen && declined.payDisabled === false);

  // 9. A good card then succeeds
  const paid = await cdp.eval(`(async () => {
    const input = document.querySelector('#card');
    input.value = '4242424242424242';
    document.querySelector('.checkout__form button[type=submit]').click();
    await new Promise(r => setTimeout(r, 500));
    return document.querySelector('.status').textContent;
  })()`);
  check('a valid card completes the payment', /Paid/i.test(paid), paid);

  // 10. No innerHTML with data: the title is injected as text
  await cdp.send('Page.navigate', { url: `${BASE}/events.html` });
  await waitFor(cdp, 'document.querySelectorAll(".card__title a").length > 0', { label: 'cards for XSS check' });
  const xssSafe = await cdp.eval(`(() => {
    const node = document.querySelector('.card__title a');
    // A title rendered as markup would have child elements; as text it has none.
    return node.childElementCount === 0 && node.textContent.length > 0;
  })()`);
  check('titles render as text, not markup', xssSafe);
}

// --- main -----------------------------------------------------------------
const userDataDir = await mkdtemp(path.join(tmpdir(), 'chrome-check-'));
const chrome = spawn(CHROME, [
  ...CHROME_ARGS.map((arg) => (arg === '--user-data-dir=' ? `--user-data-dir=${userDataDir}` : arg)),
], { stdio: 'ignore' });

let cdp;
try {
  cdp = await connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await run(cdp);
} catch (error) {
  console.error('\nERROR:', error.message);
  results.push({ name: 'browser check completed', pass: false, detail: error.message });
} finally {
  try { cdp?.ws.close(); } catch { /* already closed */ }
  chrome.kill('SIGKILL');
  await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
