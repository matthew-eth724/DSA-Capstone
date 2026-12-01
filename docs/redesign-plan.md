# Redesign plan

Second pass. The first one (`docs/design-direction.md`) is kept as the record of
what was wrong; this file supersedes it.

## What the brief actually is

A ticketing app for Nigerian events. The real material, taken from the database
rather than invented:

| Event | Venue, city | From | Seats left |
|---|---|---|---|
| Lagos Tech Meetup | Yaba Hub, Lagos Mainland | ₦2,500 | 111 |
| Abuja Jazz Night | Transcorp Hilton, Abuja | ₦7,500 | 198 |
| Port Harcourt Comedy Club | Pleasure Park, Port Harcourt | ₦3,000 | 40 |
| Santan Buildathon | Landmark Centre, Lagos | free | 246 |

Audience: someone on a phone, deciding what to do this weekend. Primary job:
find an event and get a ticket that works at the door.

## What was wrong with the first attempt

It failed the tells list on five of five counts: violet-black ground with a
single vermilion accent, warm cream paper, tracked ALL-CAPS eyebrows, middle-dot
meta strings, and monospace for small labels. None of those came from ticketing.
They were the defaults I reach for, dressed up with a rationale written after
the fact.

The one thing worth keeping is the structural idea: browsing persuades, checkout
reassures. That is true of the subject, so it stays.

## The subject's own visual language

A ticket is a **printed document with a purpose**: a stub, a serial number, a
perforation, a seat, a price, a date. Not a gig poster — the poster is the
marketing artefact *for* the event, and this app is not the promoter. It is the
thing that issues the ticket.

So the reference is **ticket stock and ticket print**: security-print guilloche
lines, the perforated stub, letterpress serials, carbon-copy forms, box-office
stationery. That is a specific, defensible direction, and it is not the poster
idea I already used.

### Colour

Taken from ticket stock, not from a mood board:

| Token | Hex | Where it comes from |
|---|---|---|
| `--stock` | `#f2ede2` | Ticket paper: warmer and greyer than cream, closer to newsprint |
| `--ink` | `#1b1b16` | Letterpress black, warm not blue |
| `--stub` | `#b8b0a0` | The unprinted margin at the edge of a ticket |
| `--stamp` | `#8c2f39` | Cancel-stamp red: a brownish oxblood, used only for strike-through and cancellation |
| `--press` | `#1f4d3d` | Box-office green, for confirmed and paid |
| `--rule` | `#c9c1b0` | The hairlines of a printed form |

Six colours, no accent colour used decoratively. Red means cancelled. Green
means paid. That is information, which is what the skill asks for.

**Deliberately not used:** near-black ground, a single bright accent, cream
`#f4f1ea`, terracotta `#d97757`. The page is printed paper, light throughout.

### Type

Two families, clearly distinct, both chosen for the print reference:

- **Display: a slab or condensed grotesque.** Tickets are set in whatever the
  printer had: heavy, tight, unglamorous. I will use a condensed heavy sans for
  event titles and prices, at large sizes, tight tracking. This replaces the
  Inter-800-everything approach.
- **Body: a text serif.** A printed form's body copy is serif. This gives the
  reading text a different voice from the display type and stops the page
  reading as a web app.

No third family. No monospace for labels — serials get the body serif with wide
letter-spacing instead, because a monospace label is one of the tells.

### Layout

Print forms are **ruled grids**, not cards. The page is a form: hairline rules
separating fields, labels in line with values, a stub that tears off.

```
+--------------------------------------------------+
|  LABEL            value, set in the serif        |  <- ruled row
+--------------------------------------------------+
|  LABEL            value                          |
+--------------------------------------------------+
```

Event list as ruled rows, not cards:

```
=============================================================
LAGOS TECH MEETUP                                    ₦2,500
Yaba Hub, Lagos Mainland                         111 seats left
-------------------------------------------------------------
ABUJA JAZZ NIGHT                                     ₦7,500
Transcorp Hilton, Abuja                          198 seats left
=============================================================
```

Left-aligned throughout. No centred text except nothing — the footer goes left
like the rest of the form.

### The one bold thing

Restraint: pick one memorable element. Here it is **the perforation**: the
booking cards on the tickets page tear off, with a real torn edge down one side,
and the event page's booking panel is a stub with a punched serial. Everything
else stays quiet: no shadows, no gradients, no large colour fields, square
corners (0 radius — a printed document has no rounded corners, and this is also
the opposite of the SaaS-card tell).

### Principles

1. Every rule encodes a boundary between fields. If it decorates, remove it.
2. Colour means state, never emphasis.
3. Serif for reading, condensed heavy for numbers and names.
4. Square corners, hairline rules, no shadows.
5. The perforation is the only flourish, and only where a ticket is.
6. Numbers get tabular figures and are set in the display face, because a price
   is the most important number on a ticketing page.

## What I will change from the current build

- Palette: seven tokens replaced.
- Type: Inter everywhere → condensed display + serif body.
- Cards → ruled rows on the browse page.
- Remove all ALL-CAPS tracked eyebrows (6 uses).
- Remove middle-dot meta strings (`venue · city` → `venue, city`).
- Remove monospace small labels.
- Radius 12–20px → 0 except the perforation.
- Keep: the browse/checkout split, the filter toggle, the class-name contract
  the browser checks select on.

## Known gap: the display face will not render for most visitors

`--display` starts with Nimbus Sans Narrow, which is a genuine condensed
grotesque and gives the ticket-print voice this design depends on. Measured in
headless Chrome on this machine, "Lagos Tech Meetup" at 64px:

| Face | Width |
|---|---|
| Nimbus Sans Narrow | 458px |
| DejaVu Sans Condensed | 550px |
| generic sans-serif | 557px |

So the face is real *here*, and it is the reason the type looks like a ticket
rather than like a web page.

It is not on Windows, macOS or Android. Every visitor outside a Linux machine
with URW fonts installed falls through to `Arial Narrow` (Windows only) or
`Impact` (present but a very different face) or a generic sans. The condensed
voice, and with it the print reference, is lost for most of the audience.

Three options, none of which I have taken without a decision:

1. **Ship a woff2.** Subset a freely-licensed condensed grotesque (Archivo
   Narrow, Barlow Condensed, League Gothic) and a serif (Source Serif, Charter)
   into `public/fonts/`. Two files, roughly 40-60KB. This is the honest fix. It
   adds binary files to the repo, but a font file is an asset, not a package, so
   it does not break the "no outside packages" rule.
2. **Rely on a widely-installed face.** `Arial Narrow` ships with Windows and
   Office; `Roboto Condensed` does not ship anywhere by default. This gives the
   look to Windows visitors and falls back elsewhere.
3. **Accept the fallback.** The layout, rules, palette and perforation still
   carry the design; only the type loses its edge.

I recommend 1. It is the only option that makes the design work for everyone,
and it is the smallest change that does.

## Resolved: the display face now ships with the page

The gap above is closed. The type is Anton (display) and Archivo (body), both
SIL Open Font Licence 1.1, vendored in `public/fonts` as latin subsets:
`anton-latin.woff2` (18KB) and `archivo-latin.woff2` (35KB). 53KB total, served
from our own origin, so `default-src 'self'` in the CSP already allows them.

Verified in headless Chrome on all six pages at 1200px and 390px: both faces
report `loaded`, and Anton measures 495px against a 557px generic fallback for
the same string, so the real face is in use rather than being substituted.

Anton ships one weight. Every `font-family: var(--display)` rule sets
`font-weight: 400`, because asking for 700 makes the browser synthesise a bold
and smear letterforms that are already very heavy.

This changes the design's voice, not just its face: Anton is the type on club
flyers and sports posters, which is the "youth" the brief asked for. The ticket
idea survives because Anton is also narrow and packed, like the print it stands
in for.
