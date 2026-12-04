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
import { createCheckinService } from './services/checkinService.js';
import { registerCheckinRoutes } from './http/checkinRoutes.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { ticketCodeFor } from './lib/ticketToken.js';
import { createSystemClock } from './lib/clock.js';

export function buildApp({
  repository,
  paymentGateway,
  logger = console,
  secret,
  ttlSeconds,
  clock: clockOption,
  offerMs,
  ticketSecret,
  loginLimiter,
  checkinLimiter,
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
  const checkinService = ticketSecret
    ? createCheckinService({ repository: repo, ticketSecret, clock })
    : null;
  const maintenance = createMaintenance({
    repository: repo, bookingService, waitlistService, clock,
  });
  const authService = createAuthService({ repository: repo, secret, ttlSeconds });
  const guards = createGuards({ secret });

  const server = createHttpServer({
    logger,
    routers: [
      registerAuthRoutes({ authService, guards, loginLimiter }),
      registerApiRoutes({
        eventService, bookingService, waitlistService, guards,
        ticketCodeFor: ticketSecret
          ? (booking) => ticketCodeFor(booking, { secret: ticketSecret, now: () => clock.now() })
          : null,
      }),
      ...(checkinService
        ? [registerCheckinRoutes({ checkinService, guards, checkinLimiter })]
        : []),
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
    checkinService,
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

  // Seed on first boot only.
  //
  // A fresh deploy has no database (data/ is gitignored), and some hosts give no
  // shell to run `npm run seed` in. So: if there is not a single published event,
  // populate the demo data. This can only ever fire once — as soon as any event is
  // published the condition is false forever — so it can never overwrite real
  // bookings.
  //
  // What it deliberately does NOT do: repopulate a database that was lost. If the
  // volume goes away, the app comes back with demo events rather than an empty
  // site, which is a reasonable trade for a capstone and a bad one for a product.
  // Logged loudly so it is never mistaken for real data.
  const publishedCount = db.prepare('SELECT COUNT(*) AS n FROM events WHERE status = ?').get('published').n;
  if (publishedCount === 0) {
    logger.error?.('No published events found: seeding demo data (first boot only).');
    const { seed } = await import('../scripts/seed.js');
    const seeded = await seed(db);
    logger.error?.(`Seeded ${seeded} demo events. Real bookings start from an empty table.`);
  }

  const { server } = buildApp({
    logger,
    repository: createSqliteRepository(db),
    secret: config.tokenSecret,
    ttlSeconds: config.tokenTtlSeconds,
    ticketSecret: config.ticketSecret,
    loginLimiter: createRateLimiter({ limit: 20, windowMs: 15 * 60 * 1000 }),
    checkinLimiter: createRateLimiter({ limit: 120, windowMs: 60 * 1000 }),
  });

  server.listen(config.port, config.host, () => {
    const { port } = server.address();
    console.log(`Group 22 Tickets App server listening on http://${config.host}:${port}`);
    console.log(`Health check: http://${config.host}:${port}/health`);
    if (config.usingDevTicketSecret) {
      console.warn('WARNING: TICKET_SECRET was not set, so a temporary one is in use.');
      console.warn('         QR codes issued before a restart stop working.');
    }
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
