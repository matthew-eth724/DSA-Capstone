# Security checklist

What this project protects, how, and what it does not. Written to be read by
whoever runs it next, not to look thorough.

## Secrets

| Secret | What it does | Where it comes from |
|---|---|---|
| `TOKEN_SECRET` | signs login tokens | environment variable, 32+ characters |
| `TICKET_SECRET` | signs ticket QR codes | environment variable, 32+ characters, **different** from the above |

- [x] No secret is committed. `.env` is in `.gitignore`; `.env.example` holds names only.
- [x] Neither secret has a default in production code. `loadTicketSecret()` throws
      if `TICKET_SECRET` is missing rather than falling back to a built-in value —
      a shared default would mean every deployment accepts every other's signatures.
- [x] The two secrets are separate. A leaked ticket secret must not mint a session,
      and rotating one must not sign everyone out.
- [ ] In development, without the variables set, the server generates temporary
      secrets and **warns loudly**. Every restart invalidates existing tokens and QR
      codes. Fine for a demo, not for anything real.

## Passwords

- [x] Hashed with scrypt, a random 16-byte salt per password, cost N=32768.
- [x] Compared in constant time, so response timing does not leak how much matched.
- [x] Never stored raw, never logged, never returned in any response.
- [x] A wrong password and an unknown email give the same message *and* take the
      same time (a decoy hash is verified when no user is found).

## Sessions

- [x] HS256 tokens, signed with `TOKEN_SECRET`, expiring after 8 hours.
- [x] The `alg` header is checked and must be HS256. A token claiming `alg: none` is
      refused regardless of what its signature looks like.
- [x] Signature compared in constant time.
- [x] The token lives in `localStorage`, which means any script on this origin can
      read it. That is a real trade-off: an XSS bug would leak it. The mitigation is
      that every page inserts data with `textContent`, never `innerHTML`, and the CSP
      below blocks inline scripts. A longer-term fix is an httpOnly cookie.

## Ticket codes

- [x] Signed, not encrypted. Anyone scanning one can read the booking reference; the
      signature is what stops it being edited.
- [x] The payload holds **only** a booking reference and an issued-at time. No name,
      no email, no amount. A code is shown to a stranger and photographed.
- [x] Refused: forged, edited, wrongly signed, for another event, for a cancelled or
      refunded booking, for an unpaid booking, and a second scan.
- [x] Two staff scanning at once: exactly one is admitted, because check-in is a
      single conditional `UPDATE ... WHERE status = 'paid'`.
- [ ] A ticket code does not expire on its own. It stops working when the booking
      does. That is deliberate: a ticket for a future event must stay valid.

## Authorisation

- [x] Roles checked on the server, never only in the page. Hiding a button is a
      convenience; `requireRole` is the boundary.
- [x] 401 means "prove who you are"; 403 means "I know who you are and the answer is
      no". Conflating them hides bugs behind a validation error.
- [x] One attendee cannot read another's booking (404, so references cannot be probed).
- [x] One organizer cannot edit another's event (403, the event is public anyway).

## Transport and browser

- [x] `Content-Security-Policy`: `script-src 'self'`, no `unsafe-inline`, no
      `unsafe-eval`, `frame-ancestors 'none'`, `object-src 'none'`.
      Every page loads its script from a file — inline `<script>` blocks were moved
      out rather than the policy being loosened.
- [x] `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
      `X-Frame-Options: DENY`.
- [x] Static files cannot escape `public/`: the resolved path is checked against the
      directory, with the separator appended so a sibling `public-secret/` cannot pass.
- [x] A stack trace never reaches the client. Unexpected errors are logged and
      answered with a bare 500.
- [ ] No HTTPS in this project. A real deployment terminates TLS in front of it; a
      token sent over plain HTTP is readable in transit.

## Abuse

- [x] Login limited per address: 20 attempts per 15 minutes. Per address, not per
      email — limiting per email would let anyone lock a real user out.
- [x] Check-in limited per address: 120 per minute, after the role check so a
      wrong-role caller cannot exhaust a real staff member's allowance.
- [ ] The limiter is **in memory, in one process**. Behind a load balancer each
      instance counts separately, so the effective limit is N times the configured
      one. Moving it to a shared store is the fix when that matters.
- [ ] `X-Forwarded-For` is deliberately not trusted; it can be spoofed, and trusting
      it without a proxy in front is a way to evade the limit entirely.

## Known gaps

- The debugging exercise (`docs/debugging-exercise.md`) is instructor-supplied and was
  not available, so that write-up is outstanding.
- `npm audit` and dependency scanning do not apply: the project has no dependencies.
