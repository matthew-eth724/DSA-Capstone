# Deployment (Railway)

The app is plain Node with no dependencies, so there is no build step. What it
does need is three things Railway does not give you by default.

## 1. Bind to all interfaces

`src/config.js` defaults `HOST` to `127.0.0.1`. A container that binds loopback
cannot be reached by Railway's health check or the proxy, so the deploy fails or
the app answers nothing. Set:

```
HOST=0.0.0.0
```

## 2. A volume, or the database disappears

Every event, booking and QR ticket lives in a SQLite file. A Railway service's
filesystem is replaced on each deploy, so without a volume the app silently
starts empty after every push.

Create a volume in the service (Railway → service → **Volumes** → mount at
`/data`), then:

```
DATABASE_FILE=/data/ticketing.db
```

Seed it once, after the first successful deploy:

```
railway run npm run seed
```

`railway run` executes locally with the service's variables, so it writes to the
mounted volume through the same `DATABASE_FILE`.

## 3. Two secrets, and they must differ

If `TOKEN_SECRET` is absent the app generates a fresh one at boot, which
invalidates every login on every restart. If `TICKET_SECRET` is also absent it
generates another, which invalidates every QR code already issued. And if they
are set to the *same* value, a leaked ticket-forgery tool can mint login
sessions — that separation is deliberate.

```
TOKEN_SECRET=<openssl rand -hex 32>
TICKET_SECRET=<openssl rand -hex 32>
```

Generate them separately. Do not reuse one value for both.

## The full variable set

| Variable | Value | Why |
|---|---|---|
| `HOST` | `0.0.0.0` | reachable from the proxy |
| `PORT` | set by Railway | already read from the environment |
| `DATABASE_FILE` | `/data/ticketing.db` | on the mounted volume |
| `TOKEN_SECRET` | 64 hex chars | login tokens |
| `TICKET_SECRET` | 64 hex chars, different | QR codes |

Optional: `TOKEN_TTL_SECONDS` (default 8 hours), `QUIET=1` to silence logs.

## Deploy

```
railway login
railway init
railway up
```

Then set the variables above in the dashboard or with `railway variables --set`,
create the volume, and redeploy so the mount takes effect.

## Check it worked

```
curl https://<your-app>.up.railway.app/health    # {"status":"ok"}
```

Then open the site. If the event list is empty, the volume is not mounted where
`DATABASE_FILE` points, or the seed has not run.

If every page loads but login bounces you back to the sign-in form after a
restart, `TOKEN_SECRET` is not set and is being regenerated each boot.

## What is not production-ready

Worth saying plainly, since this is a course capstone:

- SQLite with one process is correct here; it does not scale past a single
  instance, and Railway can run several.
- Payments are simulated (`src/lib/mockPaymentGateway.js`). Any card ending
  `0002` declines; everything else succeeds.
- There is no HTTPS terminator of our own — Railway provides TLS, but the app
  itself sets no HSTS. Check `src/http/securityHeaders.js` before pointing a real
  domain at it.
