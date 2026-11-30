// Entry point: read config, build the layers, listen, and shut down cleanly.
//
// This is the only place that knows how the pieces fit together. Services
// receive the repository; routes receive the services. Nothing imports its
// neighbour's sibling directly.
//
// Run with: npm start   (or: PORT=4000 npm start)

import { loadConfig } from './config.js';
import { createHttpServer } from './http/app.js';
import { registerApiRoutes } from './http/routes.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';

export function buildApp({ repository = createMemoryRepository(), paymentGateway, logger = console } = {}) {
  const gateway = paymentGateway ?? createMockPaymentGateway();

  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway: gateway });

  const server = createHttpServer({
    logger,
    routers: [registerApiRoutes({ eventService, bookingService })],
  });

  return { server, repository, paymentGateway: gateway, eventService, bookingService };
}

// Only start listening when run directly. Importing this file from a test must
// not open a socket as a side effect.
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  const config = loadConfig();
  const logger = config.quiet ? { error: () => {} } : console;
  const { server } = buildApp({ logger });

  server.listen(config.port, config.host, () => {
    const { port } = server.address();
    console.log(`Ticketing server listening on http://${config.host}:${port}`);
    console.log(`Health check: http://${config.host}:${port}/health`);
  });

  function shutdown(signal) {
    console.log(`\n${signal} received, shutting down`);
    server.close(() => process.exit(0));
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
