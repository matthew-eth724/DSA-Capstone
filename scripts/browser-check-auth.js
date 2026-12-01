#!/usr/bin/env node
// End-to-end check of Build 7's "Done when" in a real browser:
// sign up as an organizer, publish an event, sign up as an attendee, book and pay.
// Also checks the two privacy rules and the wrong-role rule.
//
// Run with: npm run check:ui (which starts a server and sets BASE_URL)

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
    } catch {
      // page mid-navigation; keep waiting
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`timed out waiting for: ${label}`);
}

const unique = () => `u${Date.now()}${Math.floor(Math.random() * 10000)}`;

async function run(cdp) {
  // --- 1. organizer signs up through the login page ---------------------
  await cdp.send('Page.navigate', { url: `${BASE}/login.html?mode=signup` });
  await waitFor(cdp, 'document.querySelector("#email") !== null', { label: 'signup form' });

  const organizerEmail = `${unique()}@example.test`;
  await cdp.eval(`(async () => {
    document.querySelector('#email').value = ${JSON.stringify(organizerEmail)};
    document.querySelector('#password').value = 'correct horse battery';
    const role = document.querySelector('#role');
    role.value = 'organizer';
    role.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('form button[type=submit]').click();
  })()`);

  await waitFor(cdp, 'Boolean(localStorage.getItem("ticketing.token"))', { label: 'token stored' });
  check('an organizer can sign up in the browser', true, organizerEmail);

  const storedUser = await cdp.eval('JSON.parse(localStorage.getItem("ticketing.user"))');
  check('the signed-in role is organizer', storedUser?.role === 'organizer', storedUser?.role);

  const noPassword = await cdp.eval(`(() => {
    const raw = localStorage.getItem('ticketing.user') ?? '';
    return !/password|hash|salt/i.test(raw);
  })()`);
  check('no password or hash is kept in the browser', noPassword);

  // --- 2. organizer publishes an event ---------------------------------
  await cdp.send('Page.navigate', { url: `${BASE}/organizer.html` });
  await waitFor(cdp, 'document.querySelector("#title") !== null', { label: 'organizer form' });

  await cdp.eval(`(async () => {
    document.querySelector('#title').value = 'Browser Test Gig';
    document.querySelector('#city').value = 'Lagos';
    document.querySelector('#venue').value = 'Test Hall';
    document.querySelector('#startsAt').value = '2026-12-20T19:00';
    document.querySelector('form button[type=submit]').click();
  })()`);

  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("Browser Test Gig"))',
    { label: 'event appears in dashboard' });
  check('an organizer can create an event', true);

  // Add a tier, then publish.
  await cdp.eval(`(async () => {
    const card = [...document.querySelectorAll('.organizer-event')].find(e => e.textContent.includes('Browser Test Gig'));
    card.querySelector('input[id^=tier-name-]').value = 'General';
    card.querySelector('input[id^=tier-price-]').value = '2500';
    card.querySelector('input[id^=tier-cap-]').value = '3';
    card.querySelector('form.form--inline button[type=submit]').click();
  })()`);

  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("1 tier"))',
    { label: 'tier added' });
  check('an organizer can add a ticket tier', true);

  await cdp.eval(`(() => {
    const card = [...document.querySelectorAll('.organizer-event')].find(e => e.textContent.includes('Browser Test Gig'));
    card.querySelector('.organizer-event__actions button').click();
  })()`);

  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("published"))',
    { label: 'event published' });
  check('an organizer can publish an event', true);

  const publishedOnHome = await cdp.eval(`(async () => {
    const res = await fetch('/api/events');
    const { events } = await res.json();
    return events.some(e => e.title === 'Browser Test Gig');
  })()`);
  check('the published event is on the public list', publishedOnHome);

  // --- 3. attendee signs up, books and pays ----------------------------
  await cdp.eval('localStorage.clear()');
  await cdp.send('Page.navigate', { url: `${BASE}/login.html?mode=signup` });
  await waitFor(cdp, 'document.querySelector("#email") !== null', { label: 'signup form again' });

  const attendeeEmail = `${unique()}@example.test`;
  await cdp.eval(`(async () => {
    document.querySelector('#email').value = ${JSON.stringify(attendeeEmail)};
    document.querySelector('#password').value = 'correct horse battery';
    const role = document.querySelector('#role');
    role.value = 'attendee';
    role.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('form button[type=submit]').click();
  })()`);
  await waitFor(cdp, 'Boolean(localStorage.getItem("ticketing.token"))', { label: 'attendee token' });
  check('an attendee can sign up in the browser', true, attendeeEmail);

  // Find the event on the home page and open it.
  await cdp.send('Page.navigate', { url: `${BASE}/events.html` });
  await waitFor(cdp, 'document.querySelectorAll(".card").length > 0', { label: 'home cards' });

  const eventHref = await cdp.eval(`(() => {
    const link = [...document.querySelectorAll('.card__title a')].find(a => a.textContent === 'Browser Test Gig');
    return link ? link.getAttribute('href') : null;
  })()`);
  check('the event is browsable', Boolean(eventHref), eventHref ?? 'not found');

  await cdp.send('Page.navigate', { url: `${BASE}${eventHref}` });
  await waitFor(cdp, 'document.querySelectorAll(".tier").length > 0', { label: 'tiers on event page' });

  await cdp.eval(`(async () => {
    document.querySelector('.tier input[type=radio]').click();
    await new Promise(r => setTimeout(r, 150));
    document.querySelector('.event__actions .button--primary').click();
  })()`);

  await waitFor(cdp, '!document.querySelector(".checkout").hidden', { label: 'checkout opens' });
  check('an attendee can book through the browser', true);

  const countdown = await cdp.eval('document.querySelector(".countdown")?.textContent ?? null');
  check('checkout shows a countdown', /^\d+:\d\d$/.test(countdown ?? ''), `countdown: ${countdown}`);

  // Declined first, then a good card: the retry must work.
  await cdp.eval(`(async () => {
    document.querySelector('#card').value = '4000000000000002';
    document.querySelector('.checkout__form button[type=submit]').click();
  })()`);
  await waitFor(cdp, '/declined/i.test(document.querySelector(".status").textContent)', { label: 'decline message' });
  check('a declined card shows an error', true);

  const retryable = await cdp.eval('!document.querySelector(".checkout").hidden && !document.querySelector(".checkout__form button[type=submit]").disabled');
  check('after a decline the attendee can try again', retryable);

  await cdp.eval(`(async () => {
    document.querySelector('#card').value = '4242424242424242';
    document.querySelector('.checkout__form button[type=submit]').click();
  })()`);
  await waitFor(cdp, '/Paid/i.test(document.querySelector(".status").textContent)', { label: 'paid message' });
  check('an attendee can pay through the browser', true);

  // --- 4. privacy: my tickets shows only mine --------------------------
  await cdp.send('Page.navigate', { url: `${BASE}/tickets.html` });
  await waitFor(cdp, 'document.querySelectorAll(".booking").length > 0', { label: 'my bookings' });
  const ticketCount = await cdp.eval('document.querySelectorAll(".booking").length');
  check('the attendee sees their booking in "My tickets"', ticketCount === 1, `${ticketCount} booking(s)`);

  // --- 5. privacy: another attendee sees nothing -----------------------
  await cdp.eval('localStorage.clear()');
  await cdp.send('Page.navigate', { url: `${BASE}/login.html?mode=signup` });
  await waitFor(cdp, 'document.querySelector("#email") !== null', { label: 'third signup' });
  await cdp.eval(`(async () => {
    document.querySelector('#email').value = ${JSON.stringify(`${unique()}@example.test`)};
    document.querySelector('#password').value = 'correct horse battery';
    document.querySelector('form button[type=submit]').click();
  })()`);
  await waitFor(cdp, 'Boolean(localStorage.getItem("ticketing.token"))', { label: 'second attendee token' });

  await cdp.send('Page.navigate', { url: `${BASE}/tickets.html` });
  // Wait for the page to finish loading rather than sleeping a fixed time. The
  // assertion is "zero bookings", which a half-loaded page also satisfies, so a
  // sleep would let this pass for the wrong reason as readily as fail.
  await waitFor(cdp, `(() => {
    const text = document.querySelector('.status')?.textContent ?? '';
    return text !== '' && !text.includes('Loading');
  })()`, { label: 'second attendee tickets settled' });
  const otherCount = await cdp.eval('document.querySelectorAll(".booking").length');
  const otherStatus = await cdp.eval("document.querySelector('.status')?.textContent ?? ''");
  check('a second attendee sees no bookings of the first',
    otherCount === 0 && !/Loading/.test(otherStatus), `${otherCount} booking(s)`);

  // --- 6. wrong role: attendee cannot open the organizer page ----------
  await cdp.send('Page.navigate', { url: `${BASE}/organizer.html` });
  // Waited for rather than slept on. A fixed 800ms was enough most of the time,
  // which made this check fail roughly one run in four when the page was slow to
  // render: it read "Loading…" and decided the wrong-role message was missing.
  await waitFor(cdp, `(() => {
    const text = document.getElementById('app')?.textContent ?? '';
    return text !== '' && !text.includes('Loading');
  })()`, { label: 'organizer page settles' });

  const organizerBlocked = await cdp.eval(`(() => {
    const text = document.getElementById('app').textContent;
    return /for organizers/i.test(text) && !document.querySelector('#title');
  })()`);
  check('an attendee is told the organizer page is not for them', organizerBlocked);
}

const userDataDir = await mkdtemp(path.join(tmpdir(), 'chrome-build7-'));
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
  results.push({ name: 'build 7 browser check completed', pass: false, detail: error.message });
} finally {
  try { cdp?.ws.close(); } catch { /* already closed */ }
  chrome.kill('SIGKILL');
  await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
