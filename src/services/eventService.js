// Event use cases. The only layer that decides what an event operation means.
//
// It receives its repository rather than importing it, so tests and Build 5 can
// pass a different one without touching this file.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { searchEvents } from '../domain/eventSearch.js';
import {
  requireDate,
  requireText,
  requireWholeNumber,
} from '../domain/validation.js';

// Turns a stored event plus its tiers into the flat shape the search layer
// expects. Built here rather than in the domain, because it needs the tiers.
function toSummary(event, tiers) {
  const cheapestPriceCents = tiers.length === 0
    ? null
    : tiers.reduce((min, tier) => (tier.priceCents < min ? tier.priceCents : min), tiers[0].priceCents);

  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    city: event.city,
    venue: event.venue,
    startsAt: event.startsAt,
    status: event.status,
    tierCount: tiers.length,
    cheapestPriceCents,
    seatsLeft: tiers.reduce((sum, tier) => sum + (tier.capacity - tier.sold), 0),
    tiers: tiers.map((tier) => ({
      id: tier.id,
      name: tier.name,
      priceCents: tier.priceCents,
      capacity: tier.capacity,
      sold: tier.sold,
      seatsLeft: tier.capacity - tier.sold,
    })),
  };
}

async function summarise(events, repository) {
  const summaries = [];
  for (const event of events) {
    const tiers = await repository.listTiersByEvent(event.id);
    summaries.push(toSummary(event, tiers));
  }
  return summaries;
}

export function createEventService({ repository }) {
  return {
    async createEvent({ title, city, venue = '', startsAt, organizerId }) {
      if (typeof organizerId !== 'string' || organizerId.trim() === '') {
        throw new DomainError('VALIDATION', 'organizerId is required');
      }

      const event = {
        id: newId(),
        organizerId,
        title: requireText(title, 'Title'),
        city: requireText(city, 'City'),
        venue: String(venue ?? '').trim(),
        startsAt: requireDate(startsAt, 'startsAt'),
        status: 'draft',
        tierIds: [],
      };

      return repository.insertEvent(event);
    },

    async addTier(eventId, { name, priceCents, capacity }) {
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');

      const tier = {
        id: newId(),
        eventId,
        name: requireText(name, 'Tier name'),
        // Money is always whole minor units. No floats, ever.
        priceCents: requireWholeNumber(priceCents, 'priceCents', 0),
        capacity: requireWholeNumber(capacity, 'capacity', 1),
        sold: 0,
      };

      await repository.insertTier(tier);
      event.tierIds = [...event.tierIds, tier.id];
      await repository.saveEvent(event);
      return tier;
    },

    async publish(eventId) {
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');

      // A published event with nothing to sell is a broken listing.
      const tiers = await repository.listTiersByEvent(eventId);
      if (tiers.length === 0) {
        throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing');
      }

      event.status = 'published';
      return repository.saveEvent(event);
    },

    async unpublish(eventId) {
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      event.status = 'draft';
      return repository.saveEvent(event);
    },

    async getEvent(eventId) {
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      const tiers = await repository.listTiersByEvent(eventId);
      return toSummary(event, tiers);
    },

    // The stored event, not a summary. Ownership checks need organizerId, and a
    // summary is for display only.
    async getRawEvent(eventId) {
      const event = await repository.getEvent(eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      return event;
    },

    // An organizer's own events, drafts included.
    async listForOrganizer(organizerId) {
      const events = await repository.listEvents();
      const mine = events.filter((event) => event.organizerId === organizerId);
      return summarise(mine, repository);
    },

    // Search, filter and sort are the domain's job. This only fetches, then
    // hands off — no rule is re-implemented here.
    async search(criteria, sortBy) {
      const events = await repository.listEvents();
      const published = events.filter((event) => event.status === 'published');
      const summaries = await summarise(published, repository);
      return searchEvents(summaries, criteria, sortBy);
    },

    // Same search, but including drafts. Used by tests and the organizer view.
    async searchAll(criteria, sortBy) {
      const events = await repository.listEvents();
      const summaries = await summarise(events, repository);
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}
