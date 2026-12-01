# Design direction

Working notes for the UI. Written before the CSS so the choices are decisions
rather than whatever came out of the keyboard.

## What this app is actually for

Three seeded events: a jazz night, a comedy club, a tech meetup. Tickets are
bought on a phone, often at night, often shortly before going out. The person is
not administering anything — they are choosing something to do.

That rules out the current look. Grey background, white cards, one blue accent is
the shape of a dashboard. It says "records management", not "you are going out".

## The idea

**Bold poster, calm checkout.**

The browse and event pages should feel like a printed gig poster: big type, strong
colour, generous space, a little attitude. The checkout, tickets and check-in pages
should feel like a receipt: quiet, precise, no jokes. Two registers, one typeface,
one palette.

The reason for the split: browsing is persuasion, checkout is reassurance. The
same loudness in both places makes paying feel unsafe.

## Colour

Picked as a pairing, not a set of unrelated swatches.

| Role | Colour | Why |
|---|---|---|
| Ground | `#12101a` ink-violet, near-black | Night-out, not office. Warm rather than a cold grey. |
| Paper | `#faf7f2` warm off-white | The "poster stock". Slightly cream, so white cards read as printed on it. |
| Accent | `#ff4d2e` signal orange | The one loud colour. Ticket stubs, marquees, urgency. Warm against the violet. |
| Second | `#5b45f5` electric indigo | Used for structure — focus, links, the pay button. Close enough to the ground to sit with it. |
| Money | `#0e7c66` deep teal | Money gets its own colour so a price is never confused with a warning. |
| Warn | `#b26a00` amber | |
| Danger | `#c0261c` red | |

Orange against violet is a complementary pair with high energy. Orange is used
*once per view* — the thing you should do. Everything else is quiet.

**Contrast, checked not assumed:** every text/background pair below meets WCAG AA
(4.5:1 for body, 3:1 for large text). Any pair that fails is used for decoration
only, never for text.

## Type

One family, wide weight range: **Inter** via system fallback stack, weights 400 to
900. Using a variable range lets a heading be 800 and a label 600 in the same face
rather than faking weight.

- Page titles: 2.5–3.5rem, weight 800, tracking −0.04em. Big enough to be a poster.
- Event titles on cards: 1.25rem, 700.
- Prices and references: tabular numerals, and references in mono so they can be
  read aloud at a door.
- Labels: 0.8125rem, 600, slightly wide tracking, uppercase on badges only.

## Shape and depth

- Cards are 16px radius, with a **hard 2px edge** rather than a soft shadow. A
  printed poster has ink edges, not drop shadows.
- One soft shadow, only on things that float (the sticky header, the checkout panel).
- The ticket stub motif: a perforated edge on booking cards, made with
  `radial-gradient` notches and a dashed rule, so a booking reads as a stub.

## Layout

- Browse: full-bleed dark band behind the page head, poster type, then cards on
  paper. The contrast between band and paper is the whole composition.
- Cards: colour-blocked top edge keyed to seat availability, not random.
- Event page: two columns on desktop (details left, sticky booking panel right);
  one column stacked on mobile.
- Everything single-column and thumb-reachable under 700px.

## What to keep

The class names the browser checks select on are a contract. Redesigning means
restyling those elements, not renaming them.

## Reduced motion and print

Transitions collapse under `prefers-reduced-motion`. Printing drops the dark band
and the shadows.
