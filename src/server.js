// Entry point: read config, build the app, listen, and shut down cleanly.
//
// Run with: npm start   (or: PORT=4000 npm start)

import { loadConfig } from './config.js';
import { createHttpServer } from './http/app.js';

const config = loadConfig();

const server = createHttpServer({
  logger: config.quiet
    ? { error: () => {} }
    : console,
});

server.listen(config.port, config.host, () => {
  const { port } = server.address();
  console.log(`Ticketing server listening on http://${config.host}:${port}`);
  console.log(`Health check: http://${config.host}:${port}/health`);
});

// Close the listener on Ctrl-C so the port is released immediately rather than
// staying in use for the next run.
function shutdown(signal) {
  console.log(`\n${signal} received, shutting down`);
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
