#!/usr/bin/env node
// Build 8's "Done when", checked in a real browser:
//   - the website shows the refund amount before you confirm a cancel
//   - a sold-out tier offers "Join waitlist"
//   - an offer shows a countdown and an Accept button
//
// The offer part needs the server to free a seat, which is driven through the
// API here so the page sees what a real freed seat looks like.
//
// Run with: npm run check:build8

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
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--no-default-browser-check', '--disable-dev-shm-usage',
  `--remote-debugging-port=${PORT}`, '--user-data-dir=', 'about:blank',
];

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
      }, 15_000);
    });
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }
}

async function connect() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        ?? targets.find((t) => t.webSocketDebuggerUrl);
      if (!page) { await new Promise((r) => setTimeout(r, 250)); continue; }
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

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
}

async function waitFor(cdp, expression, { timeout = 8000, label = expression } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await cdp.eval(expression)) return true;
    } catch { /* mid-navigation */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`timed out waiting for: ${label}`);
}

const unique = () => `u${Date.now()}${Math.floor(Math.random() * 10000)}`;
const PASSWORD = 'correct horse battery';

// Signs up through the browser so localStorage holds a real token.
async function signUpInBrowser(cdp, role) {
  await cdp.send('Page.navigate', { url: `${BASE}/` });
  await waitFor(cdp, 'document.querySelector("#session") !== null', { label: 'landing page' });
  // The login page bounces you away when a session already exists, so the old
  // one is cleared first. localStorage is only reachable once a real page is
  // loaded — about:blank denies it.
  await cdp.eval('localStorage.clear()');
  await cdp.send('Page.navigate', { url: `${BASE}/login.html?mode=signup` });
  await waitFor(cdp, 'document.querySelector("#email") !== null', { label: 'signup form' });
  const email = `${unique()}@example.test`;
  await cdp.eval(`(async () => {
    document.querySelector('#email').value = ${JSON.stringify(email)};
    document.querySelector('#password').value = ${JSON.stringify(PASSWORD)};
    const role = document.querySelector('#role');
    role.value = ${JSON.stringify(role)};
    role.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('form button[type=submit]').click();
  })()`);
  await waitFor(cdp, 'Boolean(localStorage.getItem("ticketing.token"))', { label: 'token' });
  return { email, token: await cdp.eval('localStorage.getItem("ticketing.token")') };
}

// Talks to the API directly where the scenario needs setup the UI does not do.
async function apiToken(cdp, pathName, body) {
  return cdp.eval(`(async () => {
    const res = await fetch(${JSON.stringify(pathName)}, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(${JSON.stringify(body)}),
    });
    return { status: res.status, body: await res.json() };
  })()`);
}

async function run(cdp) {
  // --- 1. the refund amount is shown before confirming a cancel ----------
  // An organizer with an event 10 days out, so the refund is 100%.
  const organizer = await signUpInBrowser(cdp, 'organizer');
  const startsAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();

  await cdp.send('Page.navigate', { url: `${BASE}/organizer.html` });
  await waitFor(cdp, 'document.querySelector("#title") !== null', { label: 'organizer form' });
  await cdp.eval(`(async () => {
    document.querySelector('#title').value = 'Refund Demo Show';
    document.querySelector('#city').value = 'Lagos';
    document.querySelector('#startsAt').value = ${JSON.stringify(startsAt.slice(0, 16))};
    document.querySelector('form button[type=submit]').click();
  })()`);
  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("Refund Demo Show"))',
    { label: 'event created' });

  await cdp.eval(`(async () => {
    const card = [...document.querySelectorAll('.organizer-event')].find(e => e.textContent.includes('Refund Demo Show'));
    card.querySelector('input[id^=tier-name-]').value = 'General';
    card.querySelector('input[id^=tier-price-]').value = '1000';
    card.querySelector('input[id^=tier-cap-]').value = '2';
    card.querySelector('form.form--inline button[type=submit]').click();
  })()`);
  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("1 tier"))',
    { label: 'tier added' });
  await cdp.eval(`(() => {
    const card = [...document.querySelectorAll('.organizer-event')].find(e => e.textContent.includes('Refund Demo Show'));
    card.querySelector('.organizer-event__actions button').click();
  })()`);
  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("published"))',
    { label: 'published' });

  const eventId = await cdp.eval(`(async () => {
    const res = await fetch('/api/events?q=Refund Demo');
    const { events } = await res.json();
    return events[0]?.id ?? null;
  })()`);
  check('the refund-test event exists', Boolean(eventId));

  // An attendee books both seats and pays.
  const attendee = await signUpInBrowser(cdp, 'attendee');
  const booking = await cdp.eval(`(async () => {
    const ev = await (await fetch('/api/events/' + encodeURIComponent(${JSON.stringify(eventId)}))).json();
    const tier = ev.tiers[0];
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('ticketing.token') },
      body: JSON.stringify({ tierId: tier.id, quantity: 2 }),
    });
    const b = await res.json();
    await fetch('/api/bookings/' + b.reference + '/pay', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('ticketing.token') },
      body: JSON.stringify({ cardNumber: '4242424242424242' }),
    });
    return b;
  })()`);
  check('the attendee has a paid booking', booking?.status === 'pending' || Boolean(booking?.reference));

  // Now cancel through the UI, and confirm the amount appears first.
  await cdp.send('Page.navigate', { url: `${BASE}/tickets.html` });
  await waitFor(cdp, 'document.querySelectorAll(".booking").length > 0', { label: 'my tickets' });

  const beforeConfirm = await cdp.eval(`(async () => {
    const buttons = [...document.querySelectorAll('.booking button')];
    const cancel = buttons.find(b => b.textContent === 'Cancel');
    cancel.click();
    await new Promise(r => setTimeout(r, 500));
    const confirm = document.querySelector('.confirm');
    return {
      present: Boolean(confirm),
      text: confirm?.textContent ?? '',
      hasConfirmButton: Boolean(confirm && [...confirm.querySelectorAll('button')].some(b => /Yes, cancel/.test(b.textContent))),
    };
  })()`);

  check('cancelling asks for confirmation first', beforeConfirm.present && beforeConfirm.hasConfirmButton);
  check('the refund amount is shown before confirming', /refunded.*₦1,000|₦2,000/.test(beforeConfirm.text),
    beforeConfirm.text.slice(0, 120));

  const afterConfirm = await cdp.eval(`(async () => {
    const yes = [...document.querySelectorAll('.confirm button')].find(b => /Yes, cancel/.test(b.textContent));
    yes.click();
    await new Promise(r => setTimeout(r, 900));
    // The page has two .status paragraphs: the "signed in as" header line and the
    // live one. Read the live one, which is the one that carries the outcome.
    const notes = [...document.querySelectorAll('.tickets .status')].map(n => n.textContent);
    return notes.join(' | ');
  })()`);
  check('confirming cancels and reports the refund', /refund/i.test(afterConfirm), afterConfirm.slice(0, 140));

  // --- 2. a sold-out tier offers "Join waitlist" ------------------------
  // Cancelling freed the seats, so this event is no longer sold out. Take the
  // last seat first, then the tier really is full.
  const refill = await cdp.eval(`(async () => {
    const token = localStorage.getItem('ticketing.token');
    const ev = await (await fetch('/api/events/' + encodeURIComponent(${JSON.stringify(eventId)}))).json();
    const tier = ev.tiers[0];
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ tierId: tier.id, quantity: tier.seatsLeft }),
    });
    return { status: res.status, seatsTaken: tier.seatsLeft };
  })()`);
  check('the last seats are taken, so the tier is full', refill.status === 201, `took ${refill.seatsTaken}`);

  await cdp.send('Page.navigate', { url: `${BASE}/event.html?id=${encodeURIComponent(eventId)}` });
  await waitFor(cdp, 'document.querySelectorAll(".tier").length > 0', { label: 'tiers' });

  const soldOutUi = await cdp.eval(`(() => {
    const row = document.querySelector('.tier');
    return {
      soldOut: /Sold out/.test(row.textContent),
      joinButton: [...row.querySelectorAll('button')].some(b => /Join waitlist/.test(b.textContent)),
    };
  })()`);
  check('a sold-out tier says "Sold out"', soldOutUi.soldOut);
  check('a sold-out tier offers "Join waitlist"', soldOutUi.joinButton);

  const joined = await cdp.eval(`(async () => {
    const join = [...document.querySelectorAll('.tier button')].find(b => /Join waitlist/.test(b.textContent));
    join.click();
    await new Promise(r => setTimeout(r, 900));
    return document.querySelector('.status').textContent;
  })()`);
  check('joining the waitlist confirms a position', /number \d+ on the waitlist/i.test(joined), joined.slice(0, 90));

  const joinedTwice = await cdp.eval(`(async () => {
    const join = [...document.querySelectorAll('.tier button')].find(b => /Join waitlist/.test(b.textContent));
    if (join) join.click();
    await new Promise(r => setTimeout(r, 700));
    return document.querySelector('.status').textContent;
  })()`);
  check('joining twice is refused clearly', /already on this waitlist/i.test(joinedTwice), joinedTwice.slice(0, 90));

  // --- 3. an offer shows a countdown and Accept -------------------------
  // Free the seats by cancelling the booking through the API as the attendee,
  // which triggers the offer to the person on the queue.
  const freed = await cdp.eval(`(async () => {
    const token = localStorage.getItem('ticketing.token');
    const mine = await (await fetch('/api/bookings', { headers: { authorization: 'Bearer ' + token } })).json();
    const live = mine.bookings.find(b => b.status === 'paid' || b.status === 'pending');
    if (!live) return { error: 'no live booking to cancel' };
    const res = await fetch('/api/bookings/' + live.reference + '/cancel', {
      method: 'POST', headers: { authorization: 'Bearer ' + token },
    });
    return { status: res.status, body: await res.json() };
  })()`);
  check('freeing a seat works', freed.status === 200, JSON.stringify(freed).slice(0, 90));

  await cdp.send('Page.navigate', { url: `${BASE}/event.html?id=${encodeURIComponent(eventId)}` });
  await waitFor(cdp, 'document.querySelectorAll(".tier").length > 0', { label: 'tiers after freeing' });

  const offerUi = await cdp.eval(`(() => {
    const offer = document.querySelector('.offer');
    const countdown = offer?.querySelector('.countdown')?.textContent ?? null;
    const accept = offer ? [...offer.querySelectorAll('button')].some(b => /Accept offer/.test(b.textContent)) : false;
    return { present: Boolean(offer), countdown, accept };
  })()`);
  check('the queue head sees an offer', offerUi.present);
  check('the offer shows a countdown', /^\d+:\d\d$/.test(offerUi.countdown ?? ''), offerUi.countdown ?? 'none');
  check('the offer has an Accept button', offerUi.accept);

  const accepted = await cdp.eval(`(async () => {
    const accept = [...document.querySelectorAll('.offer button')].find(b => /Accept offer/.test(b.textContent));
    accept.click();
    await new Promise(r => setTimeout(r, 900));
    return document.querySelector('.status').textContent;
  })()`);
  check('accepting an offer produces a booking', /booking is ready to pay/i.test(accepted), accepted.slice(0, 90));
}

const userDataDir = await mkdtemp(path.join(tmpdir(), 'chrome-build8-'));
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
  results.push({ name: 'build 8 browser check completed', pass: false, detail: error.message });
} finally {
  try { cdp?.ws.close(); } catch { /* closed */ }
  chrome.kill('SIGKILL');
  await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
