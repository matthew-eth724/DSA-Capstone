#!/usr/bin/env node
// Starts the server on a free port, runs the browser checks against it, stops it.
//
// Run with: npm run check:ui
//
// Split from browser-check.js so the browser script only has to know a URL.
// The port is asked for from the OS (listen on 0), then closed, then reused —
// which avoids clashing with anything else already running on this machine.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function waitForHealth(base, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

const port = await findFreePort();
const base = `http://127.0.0.1:${port}`;

// From Build 7 the pages read the real API, so the checks need real data.
// A throwaway database, in the temp dir, removed afterwards.
const { mkdtemp, rm } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const { generateSecret } = await import('../src/lib/token.js');

const dbDir = await mkdtemp(path.join(tmpdir(), 'ticketing-ui-'));
const dbFile = path.join(dbDir, 'ui.db');
const secret = generateSecret();

let server = null;
let exitCode = 1;
try {
  // Seed first: the browse page needs published events to show.
  await new Promise((resolve, reject) => {
    const seeder = spawn(process.execPath, ['scripts/seed.js'], {
      cwd: path.resolve(HERE, '..'),
      env: { ...process.env, DATABASE_FILE: dbFile },
      stdio: 'ignore',
    });
    seeder.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`seed failed (${code})`))));
  });

  // The server is started only AFTER seeding finishes. It used to be spawned at
  // module level, so two processes opened the same SQLite file at once and the
  // seeder intermittently failed with "seed failed (1)" — about one run in five.
  server = spawn(process.execPath, ['src/server.js'], {
    cwd: path.resolve(HERE, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_FILE: dbFile,
      QUIET: '1',
      TOKEN_SECRET: secret,
    },
    stdio: 'ignore',
  });

  if (!await waitForHealth(base)) {
    throw new Error(`server did not start on ${base}`);
  }

  exitCode = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['scripts/browser-check.js'], {
      cwd: path.resolve(HERE, '..'),
      env: { ...process.env, BASE_URL: base },
      stdio: 'inherit',
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
} catch (error) {
  console.error('ERROR:', error.message);
} finally {
  // Kill only the server we started, by pid.
  server?.kill('SIGTERM');
  // Remove the throwaway database.
  await rm(dbDir, { recursive: true, force: true }).catch(() => {});
}

process.exit(exitCode);
