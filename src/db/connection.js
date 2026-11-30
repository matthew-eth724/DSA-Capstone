// The database connection.
//
// node:sqlite is built into Node, so there is no package to install. Two details
// matter and are easy to miss:
//
//   1. SQLite ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on
//      EVERY connection. It is off by default, so the constraints in schema.sql
//      would silently do nothing.
//   2. WAL mode lets a reader and a writer work at the same time, which matters
//      as soon as two requests overlap.

import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(HERE, 'schema.sql');

export function openDatabase(location = ':memory:') {
  const db = new DatabaseSync(location);

  // Must be set per connection, and must come before any write.
  db.exec('PRAGMA foreign_keys = ON');
  // WAL is only meaningful for a file database; :memory: rejects it, so guard.
  if (location !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL');
  }
  // Wait rather than fail immediately when another connection holds the write
  // lock. This is a queue, not a lock on the logic — see note in sqlite.js.
  db.exec('PRAGMA busy_timeout = 5000');

  db.exec(readFileSync(SCHEMA_PATH, 'utf8'));
  return db;
}

// Runs a function inside a transaction and rolls back if it throws.
// Used for multi-statement writes that must not half-happen.
export function inTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Rolling back a transaction that already aborted is not worth throwing over.
    }
    throw error;
  }
}
