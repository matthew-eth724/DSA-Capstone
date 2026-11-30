# Architecture

Three layers and a data model. The point of the layering is that business rules
live in exactly one place, and that place has no idea HTTP exists.

## Layers

```mermaid
flowchart TD
    Client["Browser / curl"] -->|"HTTP"| Routes["src/http/<br/>routes, router, app"]
    Routes -->|"calls"| Domain["src/domain/<br/>rules, state machine, search"]
    Routes -->|"calls"| Services["src/services/<br/>use cases"]
    Services -->|"calls"| Domain
    Services -->|"calls"| Repos["src/repositories/<br/>data access"]
    Repos -->|"reads/writes"| DB[("SQLite<br/>(Build 5)")]
    Repos -.->|"Build 3-4:<br/>in-memory Maps"| Memory[("store")]
```

Arrows only ever point downwards. Nothing calls upwards.

- **Routes** (`src/http/`) may: parse the request, read params and the body, call a
  service, and choose a status code from the error code. May not: contain a business
  rule, touch a Map or the database, or decide whether a booking move is legal.
- **Services** (`src/services/`) may: run one use case end to end — book a seat, cancel a
  booking — coordinating rules and data. May not: know about `req`, `res`, HTTP status
  codes, or JSON.
- **Domain** (`src/domain/`) may: hold the rules as pure functions and data. May not: do
  I/O, read the clock, import `node:http`, or import anything from services or routes.
- **Repositories** (`src/repositories/`) may: turn storage into plain objects and back.
  May not: enforce a business rule. If a rule matters, it belongs in the domain, because
  a rule that lives only in a query is a rule the next repository will forget.

## Data model

```mermaid
erDiagram
    USERS ||--o{ EVENTS : organizes
    USERS ||--o{ BOOKINGS : makes
    EVENTS ||--o{ TICKET_TIERS : has
    TICKET_TIERS ||--o{ BOOKINGS : "is booked in"
    TICKET_TIERS ||--o{ WAITLIST_ENTRIES : "is waited for"

    USERS {
        text id PK
        text name
        text email
        text role "organizer | attendee | staff"
    }
    EVENTS {
        text id PK
        text organizer_id FK
        text title
        text city
        text venue
        text starts_at
        text status "draft | published"
    }
    TICKET_TIERS {
        text id PK
        text event_id FK
        text name
        integer price_cents "whole minor units"
        integer capacity
        integer sold
    }
    BOOKINGS {
        text id PK
        text reference "unique, shown to the attendee"
        text user_id FK
        text tier_id FK
        integer quantity
        integer amount_cents "whole minor units"
        text status "see state machine"
        text created_at
    }
    WAITLIST_ENTRIES {
        text tier_id FK
        text user_id
        integer quantity
        integer position
    }
```

Money is stored as whole minor units (kobo or cents) in every table. There is no float
anywhere in the money path, because `0.1 + 0.2` is not `0.3` and a refund that is one
kobo wrong is a bug report.

## Booking life cycle

Generated from `src/domain/bookingStateMachine.js` by `toMermaidStateDiagram()`, so this
diagram cannot drift away from the code that enforces it.

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> paid
    pending --> cancelled
    paid --> checked_in
    paid --> refunded
    paid --> cancelled
    cancelled --> [*]
    refunded --> [*]
    checked_in --> [*]
```

| State | Meaning | Can move to |
|---|---|---|
| `pending` | Seats held, not yet paid for. Expires in Build 8. | `paid`, `cancelled` |
| `paid` | Money taken. Holds seats. | `checked_in`, `refunded`, `cancelled` |
| `cancelled` | Given up. Seats released. **Final.** | nothing |
| `refunded` | Money returned. Seats released. **Final.** | nothing |
| `checked_in` | Used at the door. **Final.** | nothing |

An illegal move throws `DomainError` with the code `INVALID_TRANSITION`, and the booking
is left exactly as it was. Paying for a cancelled booking is the example the brief gives;
it is refused, and there is a test for it.

## Errors

Every error leaves the server in one shape, so a client parses one thing:

```json
{ "error": { "code": "SOLD_OUT", "message": "General is sold out", "details": {} } }
```

`src/http/app.js` holds the single code-to-status map. A route handler never writes an
HTTP number itself. An unexpected error is logged server-side and answered with a bare
`500 INTERNAL_ERROR`: a stack trace never reaches the client, because it leaks file paths
and internals, and it is not the client's business.

## Static files

`public/` is served directly, with the resolved path checked to be inside it. Traversal
is refused with a `404` rather than a `403`, because "that file exists but is private"
tells an attacker the layout of the server.
