# R-48 Closing the side note and the sheet

Status: done (#177, 2026-12-03)
Blocked by: -
Size: S
Branch: `fix-side-note-close`
Model: Opus

From `docs/TODO.md` section 3 (small fixes without a ticket), two lines:

1. "Escape doesn't close the side note."
2. "The URL keeps `entity=` after the sheet closes."

On a phone or tablet (below 1024 px) the player viewer shows an entity in a bottom sheet. Closing
the sheet (its X, Escape, a tap outside, a swipe) only hid it: `openId` stayed set, so the URL sync
in `AtlasViewer` kept `entity=`, and a reload or a Back over that entry opened the sheet again.

## Acceptance criteria

- Closing the sheet with Escape or its close button removes `entity=` from the URL with a replace
  (no new Back entry), and the sheet stays closed.
- "Show on map" in the sheet still only hides it: the pin stays selected, so `entity=` stays.
- Escape on a wide screen closes the side note (the desktop aside) on v2 output too, with a replace.
- Escape keeps its order: the hover peek, then search, then the side note (N129).

## Touches

`src/pages/AtlasViewer.tsx` (the sheet's close), `src/test/pages/AtlasViewer.v2.test.tsx`,
`docs/TODO.md`.

## Done (2026-12-03)

- Item 2: the sheet's `onOpenChange(false)` and its close button call `closeSheet`, which clears
  `openId` as well as the sheet state; the existing URL sync drops `entity=` with a replace. Tests
  (v2 output, 375 px): Escape and the close button each drop it without a Back entry. Both failed
  before the change. While the sheet slides out it shows the empty state, as it already did when
  Back closed it.
- Item 1: not reproduced, left open in `docs/TODO.md`. The desktop aside has closed on Escape since
  N129 (2026-07-29, test in `AtlasViewer.smoke.test.tsx`, v1), and the sheet closes on Escape
  through Radix. A new v2 test (1280 px) passes before and after the change. The TODO line needs
  where it was seen (page, width, what had focus) before anything can be fixed.
- Not checked in a real browser.
