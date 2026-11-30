// The SQLite repository.
//
// Same methods as memory.js, so no service changes. Two rules hold throughout:
// every value goes in as a `?` placeholder, and no SQL is ever built by joining
// strings with data.
//
// Note on reserveSeats: it is ONE statement that both checks and writes. That is
// the whole fix for overselling. A read-then-write would leave a gap between the
// two where another request can slip in, no matter how fast it is.

import { newId, referenceCode } from '../domain/ids.js';

// A row from SQLite is a null-prototype object with snake_case columns; services
// expect plain objects with camelCase fields. The translation happens here, at
// the boundary, so neither side has to know about the other's naming.
const row = (value) => (value ? { ...value } : value);
const rows = (list) => list.map(row);

const toEvent = (value) => {
  if (!value) return value;
  return {
    id: value.id,
    organizerId: value.organizer_id,
    title: value.title,
    city: value.city,
    venue: value.venue,
    startsAt: value.starts_at,
    status: value.status,
  };
};

const toTier = (value) => {
  if (!value) return value;
  return {
    id: value.id,
    eventId: value.event_id,
    name: value.name,
    priceCents: value.price_cents,
    capacity: value.capacity,
    sold: value.sold,
  };
};

const toUser = (value) => {
  if (!value) return value;
  return {
    id: value.id,
    name: value.name,
    email: value.email,
    role: value.role,
    passwordSalt: value.password_salt,
    passwordHash: value.password_hash,
    createdAt: value.created_at,
  };
};

const toBooking = (value) => {
  if (!value) return value;
  return {
    id: value.id,
    reference: value.reference,
    userId: value.user_id,
    tierId: value.tier_id,
    eventId: value.event_id,
    quantity: value.quantity,
    amountCents: value.amount_cents,
    status: value.status,
    createdAt: value.created_at,
    paidAt: value.paid_at,
    cancelledAt: value.cancelled_at,
    refundedCents: value.refunded_cents ?? null,
    checkedInAt: value.checked_in_at ?? null,
    checkedInBy: value.checked_in_by ?? null,
    chargeId: value.charge_id,
  };
};

export function createSqliteRepository(db) {
  // Prepared once, reused. placeholders only.
  const statements = {
    insertEvent: db.prepare(`INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
                             VALUES (?, ?, ?, ?, ?, ?, ?)`),
    getEvent: db.prepare('SELECT * FROM events WHERE id = ?'),
    saveEvent: db.prepare(`UPDATE events SET organizer_id = ?, title = ?, city = ?, venue = ?,
                           starts_at = ?, status = ? WHERE id = ?`),
    listEvents: db.prepare('SELECT * FROM events'),
    findUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    findUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
    insertUser: db.prepare(`INSERT INTO users (id, name, email, role, password_salt, password_hash, created_at)
                             VALUES (?, ?, ?, ?, ?, ?, ?)`),
    listTierIdsForEvent: db.prepare('SELECT id FROM ticket_tiers WHERE event_id = ?'),

    insertTier: db.prepare(`INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
                            VALUES (?, ?, ?, ?, ?, ?)`),
    getTier: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    saveTier: db.prepare(`UPDATE ticket_tiers SET name = ?, price_cents = ?, capacity = ?, sold = ?
                          WHERE id = ?`),
    listTiersByEvent: db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ?'),

    insertBooking: db.prepare(`INSERT INTO bookings
      (id, reference, user_id, tier_id, event_id, quantity, amount_cents, status, created_at, paid_at, cancelled_at, refunded_cents, charge_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    getBooking: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    getBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    saveBooking: db.prepare(`UPDATE bookings SET status = ?, paid_at = ?, cancelled_at = ?, charge_id = ?
                             WHERE id = ?`),
    saveBookingFull: db.prepare(`UPDATE bookings
                                   SET status = ?, paid_at = ?, cancelled_at = ?, charge_id = ?, refunded_cents = ?
                                 WHERE id = ?`),
    // Compare-and-set on the status. The WHERE clause is the guard: if another
    // request already moved the booking, changes is 0 and this caller knows it
    // lost. That is what makes "release the seats exactly once" true.
    // One statement, several optional fields. SQLite cannot take a conditional
    // SET list, so the check-in columns are written from the same call: a cancel
    // passes null, a check-in passes a time and a staff id.
    transitionBooking: db.prepare(`UPDATE bookings
                                     SET status = ?, cancelled_at = ?, refunded_cents = ?,
                                         checked_in_at = COALESCE(?, checked_in_at),
                                         checked_in_by = COALESCE(?, checked_in_by)
                                   WHERE id = ? AND status = ?`),
    refundedSumForTier: db.prepare(`SELECT COUNT(*) AS n FROM bookings
                                     WHERE tier_id = ? AND status = 'refunded'`),
    listExpiredPending: db.prepare(`SELECT * FROM bookings
                                     WHERE status = 'pending' AND created_at < ?
                                     ORDER BY created_at`),
    listBookingsByUser: db.prepare('SELECT * FROM bookings WHERE user_id = ?'),
    referenceExists: db.prepare('SELECT 1 FROM bookings WHERE reference = ? LIMIT 1'),
    // bookings.user_id is a FOREIGN KEY on users, but there is no signup until
    // Build 7. Rather than weaken the constraint, make sure a bare user row
    // exists the first time an id is seen. INSERT OR IGNORE keeps it idempotent.
    ensureUser: db.prepare('INSERT OR IGNORE INTO users (id, name, email, role) VALUES (?, ?, ?, ?)'),

    listWaitlist: db.prepare('SELECT * FROM waitlist_entries WHERE tier_id = ? ORDER BY position'),
    saveOffer: db.prepare(`INSERT INTO waitlist_offers (tier_id, user_id, quantity, entry_id, expires_at)
                           VALUES (?, ?, ?, ?, ?)
                           ON CONFLICT(tier_id) DO UPDATE SET
                             user_id = excluded.user_id, quantity = excluded.quantity,
                             entry_id = excluded.entry_id, expires_at = excluded.expires_at`),
    getOffer: db.prepare('SELECT * FROM waitlist_offers WHERE tier_id = ?'),
    clearOffer: db.prepare('DELETE FROM waitlist_offers WHERE tier_id = ?'),
    deleteWaitlist: db.prepare('DELETE FROM waitlist_entries WHERE tier_id = ?'),
    insertWaitlist: db.prepare(`INSERT INTO waitlist_entries (id, tier_id, user_id, quantity, position, joined_at)
                                VALUES (?, ?, ?, ?, ?, ?)`),
  };

  return {
    // --- users ----------------------------------------------------------
    async findUserByEmail(email) {
      return toUser(statements.findUserByEmail.get(email));
    },

    async findUserById(userId) {
      return toUser(statements.findUserById.get(userId));
    },

    async insertUser(user) {
      statements.insertUser.run(
        user.id, user.name ?? null, user.email, user.role,
        user.passwordSalt, user.passwordHash, user.createdAt,
      );
      return this.findUserById(user.id);
    },

    // --- events ---------------------------------------------------------
    async insertEvent(event) {
      statements.insertEvent.run(
        event.id, event.organizerId, event.title, event.city,
        event.venue ?? '', event.startsAt, event.status,
      );
      return this.getEvent(event.id);
    },

    async getEvent(eventId) {
      const event = toEvent(statements.getEvent.get(eventId));
      if (!event) return event;
      // Services read event.tierIds, so it has to be assembled here: the
      // database stores the relationship the other way round.
      event.tierIds = statements.listTierIdsForEvent.all(eventId).map((t) => t.id);
      return event;
    },

    async saveEvent(event) {
      const result = statements.saveEvent.run(
        event.organizerId, event.title, event.city, event.venue ?? '',
        event.startsAt, event.status, event.id,
      );
      if (result.changes === 0) return null;
      return this.getEvent(event.id);
    },

    // The services expect `tierIds` on an event. The database keeps that as a
    // foreign key the other way round, so it is assembled here rather than
    // stored twice and allowed to disagree with itself.
    async listEvents() {
      const all = statements.listEvents.all().map(toEvent);
      return all.map((event) => ({
        ...event,
        tierIds: statements.listTierIdsForEvent.all(event.id).map((t) => t.id),
      }));
    },

    // --- tiers ----------------------------------------------------------
    async insertTier(tier) {
      statements.insertTier.run(
        tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold ?? 0,
      );
      return this.getTier(tier.id);
    },

    async getTier(tierId) {
      return toTier(statements.getTier.get(tierId));
    },

    async saveTier(tier) {
      const result = statements.saveTier.run(
        tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id,
      );
      if (result.changes === 0) return null;
      return this.getTier(tier.id);
    },

    async listTiersByEvent(eventId) {
      return statements.listTiersByEvent.all(eventId).map(toTier);
    },

    // --- the overselling fix --------------------------------------------
    // One statement does the check and the write together. SQLite applies it
    // atomically, so two callers cannot both see "1 seat left" and both write.
    // `changes` tells us whether THIS call was the one that won.
    async reserveSeats(tierId, quantity) {
      const statement = db.prepare(
        `UPDATE ticket_tiers
            SET sold = sold + ?
          WHERE id = ?
            AND sold + ? <= capacity`,
      );
      const result = statement.run(quantity, tierId, quantity);
      return result.changes === 1;
    },

    async releaseSeats(tierId, quantity) {
      const statement = db.prepare(
        'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold - ? >= 0',
      );
      statement.run(quantity, tierId, quantity);
    },

    // --- bookings -------------------------------------------------------
    async insertBooking(booking) {
      statements.ensureUser.run(booking.userId, null, null, null);
      statements.insertBooking.run(
        booking.id, booking.reference, booking.userId, booking.tierId, booking.eventId,
        booking.quantity, booking.amountCents, booking.status, booking.createdAt,
        booking.paidAt ?? null, booking.cancelledAt ?? null, booking.refundedCents ?? null, booking.chargeId ?? null,
      );
      return this.getBookingByReference(booking.reference);
    },

    async getBooking(bookingId) {
      return toBooking(statements.getBooking.get(bookingId));
    },

    async getBookingByReference(reference) {
      return toBooking(statements.getBookingByReference.get(reference));
    },

    async saveBooking(booking) {
      const result = statements.saveBookingFull.run(
        booking.status, booking.paidAt ?? null, booking.cancelledAt ?? null,
        booking.chargeId ?? null, booking.refundedCents ?? null, booking.id,
      );
      if (result.changes === 0) return null;
      return this.getBookingByReference(booking.reference);
    },

    // Moves a booking only if it is still in `fromStatus`. Returns the updated
    // booking, or null when another caller got there first. This is the guard
    // that makes a double cancel release the seats only once.
    async transitionBooking(bookingId, {
      fromStatus, toStatus, cancelledAt = null, refundedCents = null,
      checkedInAt = null, checkedInBy = null,
    }) {
      const result = statements.transitionBooking.run(
        toStatus, cancelledAt, refundedCents, checkedInAt, checkedInBy, bookingId, fromStatus,
      );
      if (result.changes === 0) return null;
      return this.getBooking(bookingId);
    },

    async listExpiredPending(cutoffIso) {
      return statements.listExpiredPending.all(cutoffIso).map(toBooking);
    },

    async listBookingsByUser(userId) {
      return statements.listBookingsByUser.all(userId).map(toBooking);
    },

    async referenceExists(reference) {
      return statements.referenceExists.get(reference) !== undefined;
    },

    async allocateReference() {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const candidate = referenceCode();
        if (statements.referenceExists.get(candidate) === undefined) return candidate;
      }
      throw new Error('Could not allocate a unique booking reference');
    },

    newId,

    // --- offers (Build 8) ------------------------------------------------
    async saveOffer(offer) {
      statements.saveOffer.run(offer.tierId, offer.userId, offer.quantity, offer.entryId ?? null, offer.expiresAt);
    },

    async getOffer(tierId) {
      const offer = statements.getOffer.get(tierId);
      if (!offer) return null;
      return {
        tierId: offer.tier_id,
        userId: offer.user_id,
        quantity: offer.quantity,
        entryId: offer.entry_id,
        expiresAt: offer.expires_at,
      };
    },

    async clearOffer(tierId) {
      statements.clearOffer.run(tierId);
    },

    // --- waitlists (used from Build 8) ----------------------------------
    async listWaitlist(tierId) {
      // Waitlist rows use snake_case like every other table, so they are mapped
      // here too. Returning raw rows silently gave the service undefined userIds.
      return statements.listWaitlist.all(tierId).map((entry) => ({
        id: entry.id,
        userId: entry.user_id,
        quantity: entry.quantity,
        position: entry.position,
        joinedAt: entry.joined_at,
      }));
    },

    async saveWaitlist(tierId, entries) {
      statements.deleteWaitlist.run(tierId);
      entries.forEach((entry, index) => {
        statements.insertWaitlist.run(
          entry.id ?? newId(), tierId, entry.userId, entry.quantity, index + 1,
          entry.joinedAt ?? new Date().toISOString(),
        );
      });
    },

    async reset() {
      db.exec('DELETE FROM bookings');
      db.exec('DELETE FROM waitlist_offers');
      db.exec('DELETE FROM waitlist_entries');
      db.exec('DELETE FROM ticket_tiers');
      db.exec('DELETE FROM events');
      db.exec('DELETE FROM users');
    },

    // Exposed so callers can group statements in a transaction.
    get db() {
      return db;
    },
  };
}
