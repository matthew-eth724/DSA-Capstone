// Configuration, read once at startup.
//
// Reading the environment here rather than scattered through the code means a
// bad value fails loudly at boot instead of on the first request that needs it.

import { generateSecret } from './lib/token.js';

const DEFAULT_PORT = 3000;

export function loadConfig(env = process.env) {
  const rawPort = env.PORT;
  let port = DEFAULT_PORT;

  if (rawPort !== undefined && String(rawPort).trim() !== '') {
    port = Number(rawPort);
    // Number('') is 0 and Number('abc') is NaN; both would produce a server
    // that listens somewhere nobody expects.
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`PORT must be a whole number between 0 and 65535, got: ${rawPort}`);
    }
  }

  // A real deployment must supply TOKEN_SECRET, and TICKET_SECRET separately. A
  // ticket secret that is also the login secret means a leaked ticket forgery
  // tool can mint sessions.
  const usingDevSecret = !env.TOKEN_SECRET;
  const tokenSecret = usingDevSecret ? generateSecret() : env.TOKEN_SECRET;

  const usingDevTicketSecret = !env.TICKET_SECRET;
  const ticketSecret = usingDevTicketSecret ? generateSecret() : env.TICKET_SECRET;

  return {
    port,
    host: env.HOST || '127.0.0.1',
    // A file path, or ':memory:' for tests. The default keeps data across a restart.
    databaseFile: env.DATABASE_FILE || 'data/ticketing.db',
    tokenSecret,
    ticketSecret,
    usingDevSecret,
    usingDevTicketSecret,
    // 8 hours by default; tests set a small value to check expiry.
    tokenTtlSeconds: env.TOKEN_TTL_SECONDS ? Number(env.TOKEN_TTL_SECONDS) : undefined,
    // Silencing the logger in tests keeps expected-error output out of the run.
    quiet: env.QUIET === '1',
  };
}
