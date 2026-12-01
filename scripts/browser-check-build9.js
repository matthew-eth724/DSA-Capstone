#!/usr/bin/env node
// Build 9's "Done when" in a real browser, end to end:
//   organizer publishes -> attendee books, pays, sees a QR -> staff scans it ->
//   a second scan is refused -> a forged code is refused.
//
// Run with: npm run check:build9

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
      }, 20_000);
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

async function waitFor(cdp, expression, { timeout = 9000, label = expression } = {}) {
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

// Signs up in the browser so localStorage holds a real token.
async function signUp(cdp, role) {
  await cdp.send('Page.navigate', { url: `${BASE}/` });
  await waitFor(cdp, 'document.querySelector("#session") !== null', { label: 'landing page' });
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

async function run(cdp) {
  // --- 1. organizer publishes an event ---------------------------------
  await signUp(cdp, 'organizer');
  const startsAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();

  await cdp.send('Page.navigate', { url: `${BASE}/organizer.html` });
  await waitFor(cdp, 'document.querySelector("#title") !== null', { label: 'organizer form' });
  await cdp.eval(`(async () => {
    document.querySelector('#title').value = 'QR Door Show';
    document.querySelector('#city').value = 'Lagos';
    document.querySelector('#startsAt').value = ${JSON.stringify(startsAt.slice(0, 16))};
    document.querySelector('form button[type=submit]').click();
  })()`);
  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("QR Door Show"))',
    { label: 'event created' });

  await cdp.eval(`(async () => {
    const card = [...document.querySelectorAll('.organizer-event')].find(e => e.textContent.includes('QR Door Show'));
    card.querySelector('input[id^=tier-name-]').value = 'General';
    card.querySelector('input[id^=tier-price-]').value = '1500';
    card.querySelector('input[id^=tier-cap-]').value = '5';
    card.querySelector('form.form--inline button[type=submit]').click();
  })()`);
  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("1 tier"))',
    { label: 'tier added' });
  await cdp.eval(`(() => {
    const card = [...document.querySelectorAll('.organizer-event')].find(e => e.textContent.includes('QR Door Show'));
    card.querySelector('.organizer-event__actions button').click();
  })()`);
  await waitFor(cdp, '[...document.querySelectorAll(".organizer-event")].some(e => e.textContent.includes("published"))',
    { label: 'published' });
  check('an organizer publishes an event', true);

  const eventId = await cdp.eval(`(async () => {
    const res = await fetch('/api/events?q=QR Door');
    const { events } = await res.json();
    return events[0]?.id ?? null;
  })()`);

  // --- 2. attendee books, pays, and sees a QR -------------------------
  await signUp(cdp, 'attendee');
  const booking = await cdp.eval(`(async () => {
    const token = localStorage.getItem('ticketing.token');
    const ev = await (await fetch('/api/events/' + encodeURIComponent(${JSON.stringify(eventId)}))).json();
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ tierId: ev.tiers[0].id, quantity: 1 }),
    });
    return res.json();
  })()`);
  check('an attendee books', Boolean(booking?.reference), booking?.reference ?? 'failed');

  await cdp.send('Page.navigate', { url: `${BASE}/tickets.html` });
  await waitFor(cdp, 'document.querySelectorAll(".booking").length > 0', { label: 'my tickets' });

  // Pay through the page.
  await cdp.eval(`(async () => {
    const input = document.querySelector('.booking input[id^=card-]');
    input.value = '4242424242424242';
    [...document.querySelectorAll('.booking button')].find(b => b.textContent === 'Pay now').click();
  })()`);
  await waitFor(cdp, 'document.querySelector(".ticket-qr img") !== null', { label: 'QR appears after paying' });
  check('paying produces a QR code on the ticket', true);

  const qr = await cdp.eval(`(() => {
    const img = document.querySelector('.ticket-qr img');
    const code = document.querySelector('.ticket-qr__code')?.textContent ?? null;
    return {
      isImage: Boolean(img && img.src.startsWith('data:image/svg+xml')),
      size: img ? [img.width, img.height] : null,
      code,
      codeHasNoPersonalData: code ? !/@/.test(code) : false,
    };
  })()`);
  check('the QR is a rendered image', qr.isImage, qr.size ? `${qr.size[0]}x${qr.size[1]}` : 'no size');
  check('the code carries no email or personal data', qr.codeHasNoPersonalData, (qr.code ?? '').slice(0, 40));
  const ticketCode = qr.code;

  // --- 3. staff scans it and is admitted ------------------------------
  await signUp(cdp, 'staff');
  await cdp.send('Page.navigate', { url: `${BASE}/checkin.html` });
  await waitFor(cdp, 'document.querySelector("#code") !== null', { label: 'check-in form' });

  const first = await cdp.eval(`(async () => {
    document.querySelector('#code').value = ${JSON.stringify(ticketCode)};
    document.querySelector('form button[type=submit]').click();
    await new Promise(r => setTimeout(r, 900));
    const o = document.querySelector('.outcome');
    return { text: o?.textContent ?? '', cls: o?.className ?? '' };
  })()`);
  check('staff scanning a valid ticket admits it', /Admitted/i.test(first.text), first.text.slice(0, 90));

  // --- 4. a second scan is refused ------------------------------------
  const second = await cdp.eval(`(async () => {
    document.querySelector('#code').value = ${JSON.stringify(ticketCode)};
    document.querySelector('form button[type=submit]').click();
    await new Promise(r => setTimeout(r, 900));
    return document.querySelector('.outcome')?.textContent ?? '';
  })()`);
  check('a second scan is refused as a duplicate', /Already used/i.test(second), second.slice(0, 90));
  check('the duplicate reports when it was first used', /First used at/i.test(second), second.slice(0, 120));

  // --- 5. a forged code is refused ------------------------------------
  const forged = await cdp.eval(`(async () => {
    // Take a real code and change one character of the signature.
    const real = ${JSON.stringify(ticketCode)};
    const [payload, sig] = real.split('.');
    const tampered = payload + '.' + (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    document.querySelector('#code').value = tampered;
    document.querySelector('form button[type=submit]').click();
    await new Promise(r => setTimeout(r, 900));
    return document.querySelector('.outcome')?.textContent ?? '';
  })()`);
  check('a forged code is refused', /Refused/i.test(forged), forged.slice(0, 90));

  const madeUp = await cdp.eval(`(async () => {
    document.querySelector('#code').value = 'MADEUPCODE123';
    document.querySelector('form button[type=submit]').click();
    await new Promise(r => setTimeout(r, 900));
    return document.querySelector('.outcome')?.textContent ?? '';
  })()`);
  check('a made-up code is refused', /Refused/i.test(madeUp), madeUp.slice(0, 90));

  // --- 6. an attendee cannot use the door -----------------------------
  await signUp(cdp, 'attendee');
  await cdp.send('Page.navigate', { url: `${BASE}/checkin.html` });
  await new Promise((r) => setTimeout(r, 900));
  const attendeeBlocked = await cdp.eval(`(() => {
    const text = document.getElementById('app').textContent;
    return { text: text.slice(0, 120), hasForm: Boolean(document.querySelector('#code')) };
  })()`);
  check('an attendee is not offered the check-in form',
    !attendeeBlocked.hasForm && /for staff/i.test(attendeeBlocked.text),
    attendeeBlocked.text.slice(0, 70));

  // --- 7. security headers are actually served ------------------------
  const headers = await cdp.eval(`(async () => {
    const res = await fetch('/');
    return {
      csp: res.headers.get('content-security-policy'),
      nosniff: res.headers.get('x-content-type-options'),
      referrer: res.headers.get('referrer-policy'),
      frame: res.headers.get('x-frame-options'),
    };
  })()`);
  check('a Content-Security-Policy is served', /script-src 'self'/.test(headers.csp ?? ''), (headers.csp ?? '').slice(0, 60));
  check('nosniff, referrer and frame headers are served',
    headers.nosniff === 'nosniff' && headers.referrer === 'no-referrer' && headers.frame === 'DENY');
}

const userDataDir = await mkdtemp(path.join(tmpdir(), 'chrome-build9-'));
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
  results.push({ name: 'build 9 browser check completed', pass: false, detail: error.message });
} finally {
  try { cdp?.ws.close(); } catch { /* closed */ }
  chrome.kill('SIGKILL');
  await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
