// Entry point: read config, build the layers, listen, and shut down cleanly.
//
// This is the only place that knows how the pieces fit together.
//
// Run with: npm start   (or: PORT=4000 npm start)

import { loadConfig } from './config.js';
import { createHttpServer } from './http/app.js';
import { registerApiRoutes } from './http/routes.js';
import { registerAuthRoutes } from './http/authRoutes.js';
import { createGuards } from './http/guards.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { openDatabase } from './db/connection.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';
import { createAuthService } from './services/authService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createMaintenance } from './jobs/maintenance.js';
import { createSystemClock } from './lib/clock.js';

export function buildApp({
  repository,
  paymentGateway,
  logger = console,
  secret,
  ttlSeconds,
  clock: clockOption,
  offerMs,
} = {}) {
  if (!secret) {
    throw new Error('buildApp needs a token secret');
  }

  const repo = repository ?? createMemoryRepository();
  const gateway = paymentGateway ?? createMockPaymentGateway();
  const clock = clockOption ?? createSystemClock();

  // The waitlist needs a booking service, and the booking service wants to know
  // when seats are freed so it can offer them. That is a cycle, so it is closed
  // here by handing the booking service a callback that calls the waitlist.
  let waitlistService = null;
  const eventService = createEventService({ repository: repo });
  const bookingService = createBookingService({
    repository: repo,
    paymentGateway: gateway,
    clock,
    onSeatsFreed: async (tierId) => {
      if (!waitlistService) return;
      if (await waitlistService.currentOffer(tierId)) return;
      await waitlistService.offerNext(tierId);
    },
  });

  waitlistService = createWaitlistService({ repository: repo, clock });
  const maintenance = createMaintenance({
    repository: repo, bookingService, waitlistService, clock,
  });
  const authService = createAuthService({ repository: repo, secret, ttlSeconds });
  const guards = createGuards({ secret });

  const server = createHttpServer({
    logger,
    routers: [
      registerAuthRoutes({ authService, guards }),
      registerApiRoutes({ eventService, bookingService, waitlistService, guards }),
    ],
  });

  return {
    server,
    repository: repo,
    paymentGateway: gateway,
    eventService,
    bookingService,
    authService,
    guards,
    waitlistService,
    maintenance,
    clock,
  };
}

// Only start listening when run directly. Importing this file from a test must
// not open a socket as a side effect.
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  const config = loadConfig();
  const logger = config.quiet ? { error: () => {} } : console;

  // Build 5: data lives in SQLite, so it survives a restart. data/ is gitignored,
  // so create it rather than assuming it exists.
  const { mkdirSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  if (config.databaseFile !== ':memory:') {
    mkdirSync(dirname(config.databaseFile), { recursive: true });
  }

  const db = openDatabase(config.databaseFile);
  const { server } = buildApp({
    logger,
    repository: createSqliteRepository(db),
    secret: config.tokenSecret,
    ttlSeconds: config.tokenTtlSeconds,
  });

  server.listen(config.port, config.host, () => {
    const { port } = server.address();
    console.log(`Ticketing server listening on http://${config.host}:${port}`);
    console.log(`Health check: http://${config.host}:${port}/health`);
    if (config.usingDevSecret) {
      console.warn('WARNING: TOKEN_SECRET was not set, so a temporary one is in use.');
      console.warn('         Every restart invalidates existing tokens.');
    }
  });

  function shutdown(signal) {
    console.log(`\n${signal} received, shutting down`);
    server.close(() => process.exit(0));
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
