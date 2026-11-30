#!/usr/bin/env node
// Starts the server on a free port, runs the Build 7 browser checks, stops it.
//
// Run with: npm run check:build8

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSecret } from '../src/lib/token.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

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

async function waitForHealth(base, timeoutMs = 10_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if ((await fetch(`${base}/health`)).ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

const port = await findFreePort();
const base = `http://127.0.0.1:${port}`;

const server = spawn(process.execPath, ['src/server.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(port),
    DATABASE_FILE: ':memory:',
    QUIET: '1',
    // A throwaway secret: the check must never depend on, or write, a real one.
    TOKEN_SECRET: generateSecret(),
  },
  stdio: 'ignore',
});

let exitCode = 1;
try {
  if (!await waitForHealth(base)) throw new Error(`server did not start on ${base}`);

  exitCode = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['scripts/browser-check-build8.js'], {
      cwd: ROOT,
      env: { ...process.env, BASE_URL: base },
      stdio: 'inherit',
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
} catch (error) {
  console.error('ERROR:', error.message);
} finally {
  server.kill('SIGTERM');
}

process.exit(exitCode);
