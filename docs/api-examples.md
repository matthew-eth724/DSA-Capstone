# API examples

Every call in this file works with `curl`. Run them in order on a fresh server.

From Build 7 every protected call needs a signed token. Sign up first, then send it
as `Authorization: Bearer <token>`.

```bash
PORT=3000 npm start
export API=http://127.0.0.1:3000
```

## 0. Sign up and keep the tokens

An organizer, to run events:

```bash
export ORGANIZER=$(curl -s -X POST $API/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"org1@example.test","password":"correct horse battery","role":"organizer"}' \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).token))')
```

`201 Created`:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresAt": 1796160000,
  "user": { "id": "...", "email": "org1@example.test", "name": null, "role": "organizer" }
}
```

And an attendee, to book:

```bash
export ATTENDEE=$(curl -s -X POST $API/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.test","password":"correct horse battery","role":"attendee"}' \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).token))')
```

The token is base64, not encryption. Anyone can read its contents; the signature is
what stops it being edited. Nothing secret is put in it.

```bash
curl -s $API/api/auth/me -H "authorization: Bearer $ORGANIZER"
```

## 0b. Log in

```bash
curl -s -X POST $API/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"org1@example.test","password":"correct horse battery"}'
```

A wrong password and an unknown email give the same answer, so nobody can use this
endpoint to find out whether an address is registered:

```json
{ "error": { "code": "INVALID_CREDENTIALS", "message": "Email or password is incorrect" } }
```


## 1. Create an event

```bash
curl -s -X POST $API/api/events \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ORGANIZER" \
  -d '{
    "title": "Lagos Tech Meetup",
    "city": "Lagos",
    "venue": "Yaba Hub",
    "startsAt": "2026-12-05T17:00:00Z"
  }'
```

`201 Created`:

```json
{
  "id": "1d7699d2-2775-47f6-8822-a85bf60c1af5",
  "organizerId": "org-1",
  "title": "Lagos Tech Meetup",
  "city": "Lagos",
  "venue": "Yaba Hub",
  "startsAt": "2026-12-05T17:00:00.000Z",
  "status": "draft",
  "tierIds": []
}
```

The event is a `draft`, so it is not in the public list yet.

```bash
export EVENT=1d7699d2-2775-47f6-8822-a85bf60c1af5   # use your own id
```

## 2. Add a ticket tier

A draft event with no tiers cannot be published.

```bash
curl -s -X POST $API/api/events/$EVENT/tiers \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ORGANIZER" \
  -d '{"name": "General", "priceCents": 500000, "capacity": 3}'
```

`201 Created`:

```json
{
  "id": "12313374-9538-4d02-a9a0-bdcc45049325",
  "eventId": "1d7699d2-2775-47f6-8822-a85bf60c1af5",
  "name": "General",
  "priceCents": 500000,
  "capacity": 3,
  "sold": 0
}
```

Money is whole minor units (kobo). `500000` is ₦5,000.00. There is no float in the
money path, anywhere.

```bash
export TIER=12313374-9538-4d02-a9a0-bdcc45049325     # use your own id
```

## 3. Publish the event

```bash
curl -s -X POST $API/api/events/$EVENT/publish \
  -H "authorization: Bearer $ORGANIZER"
```

`200 OK` — the same event with `"status": "published"`.

Publishing an event with no tiers is refused:

```json
{ "error": { "code": "INVALID_STATE", "message": "Add at least one ticket tier before publishing" } }
```

## 4. Search published events

```bash
curl -s "$API/api/events"
curl -s "$API/api/events?q=jazz&city=Lagos&sortBy=price"
curl -s "$API/api/events?maxPriceCents=600000&onlyAvailable=true"
curl -s "$API/api/events?from=2026-12-01&to=2026-12-05"
```

```json
{ "events": [ { "id": "...", "title": "Lagos Tech Meetup", "seatsLeft": 3, "cheapestPriceCents": 500000, "tiers": [ ... ] } ] }
```

| Query parameter | Meaning |
|---|---|
| `q` | Text match on title or venue, ignoring case |
| `city` | Exact match on city, ignoring case |
| `from`, `to` | Inclusive date range. A date-only `to` covers that whole day |
| `maxPriceCents` | Only events whose cheapest tier is at or below this |
| `onlyAvailable` | `true` to hide events with no seats left |
| `sortBy` | `date` (default), `price`, or `availability` |

Only published events appear here.

## 5. Book tickets

```bash
curl -s -X POST $API/api/bookings \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ATTENDEE" \
  -d '{"tierId": "'$TIER'", "quantity": 2}'
```

`201 Created`:

```json
{
  "id": "cd26b55e-31cd-4f08-9c8a-fca032cb8f59",
  "reference": "FECY4XST",
  "userId": "ada",
  "tierId": "12313374-9538-4d02-a9a0-bdcc45049325",
  "eventId": "1d7699d2-2775-47f6-8822-a85bf60c1af5",
  "quantity": 2,
  "amountCents": 1000000,
  "status": "pending",
  "createdAt": "2026-11-30T21:57:20.005Z",
  "paidAt": null,
  "cancelledAt": null
}
```

The booking is `pending` and holds the seats. Asking for more than are left:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General", "details": { "seatsLeft": 1 } } }
```

```bash
export REF=FECY4XST                                   # use your own reference
```

## 6. Pay with a mock card

Any card succeeds. A card ending in `0002` is declined, for testing.

```bash
curl -s -X POST $API/api/bookings/$REF/pay \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ATTENDEE" \
  -d '{"cardNumber": "4242424242424242"}'
```

`200 OK`:

```json
{ "reference": "FECY4XST", "status": "paid", "amountCents": 1000000 }
```

A declined card:

```bash
curl -s -X POST $API/api/bookings/$REF/pay \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ATTENDEE" \
  -d '{"cardNumber": "4000000000000002"}'
```

`402 Payment Required`:

```json
{ "error": { "code": "PAYMENT_DECLINED", "message": "The card was declined", "details": { "reason": "card_declined" } } }
```

The booking stays `pending`, so the attendee can try again with another card.

Paying a booking that is already paid, or one that was cancelled, is refused with
`INVALID_TRANSITION` and a `409`, and the card is charged only once.

## 7. Cancel an unpaid booking

Build 4 only cancels `pending` bookings. Refunds arrive in Build 8.

```bash
curl -s -X POST $API/api/bookings/$REF/cancel -H "authorization: Bearer $ATTENDEE"
```

```json
{ "reference": "FECY4XST", "status": "cancelled" }
```

The seats go back. Cancelling a `paid` booking is refused with `INVALID_STATE` and a
`409` until Build 8 adds the refund policy.

## 8. Read a booking

```bash
curl -s $API/api/bookings/$REF -H "authorization: Bearer $ATTENDEE"
```

A booking belongs to one person. Anyone else gets `404 NOT_FOUND`, so a stranger cannot
probe for reference codes.

## Errors

Every error, from every call, looks the same:

```json
{ "error": { "code": "VALIDATION", "message": "Title is required", "details": {} } }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION` | 400 | Bad input: missing field, wrong type, fractional money |
| `BAD_JSON` | 400 | The request body is not valid JSON |
| `NOT_FOUND` | 404 | No such event, tier or booking (or not yours) |
| `SOLD_OUT` | 409 | Not enough seats left |
| `INVALID_STATE` | 409 | The operation does not apply in this state |
| `INVALID_TRANSITION` | 409 | A booking move the state machine forbids |
| `PAYMENT_DECLINED` | 402 | The mock card was declined |
| `INTERNAL_ERROR` | 500 | Something unexpected. The detail is logged, never returned |

A stack trace never reaches the client.
