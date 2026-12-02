# Polish round 2 (started 2026-11-25)

Isak's yes: 2026-11-25, same rules as round 1 (`plan.md`, "Ground rules"). Progress: `progress.md`.

## What the second audit found (2026-11-25)

One playtest of the local v2 sites after round 1 (Lantern Road and Sandbox, desktop 1440x900 and
phone 375x812). Screenshots: `previews/audit-r2/` in the main checkout (gitignored).

- A deep wheel zoom into a child can leave the camera in empty sea, the child map pushed into a
  corner.
- The "Ocean" crumb, Reset, the wheel-out floor and first load each show a different ocean view;
  the wheel cannot zoom out to the whole ocean.
- About 100 ms into a crumb glide, a route line and a child frame flash at the wrong scale.
- Phone: the scale bar and Reset sit on the minimap's corner; the ruler hint is half hidden under
  Wander and the minimap; zoom and Reset buttons are 30-32 px, the legend pill 22 px tall.
- Sea tiling seams about every 240 px; breadcrumb focus ring unlike the other controls; the Reset
  icon reads as "fullscreen"; "0 of 4 places" has no backing over map art; the sound invite never
  leaves.
- Phone: a landscape map is a 300 px strip in an 812 px screen (design choice, below).
- Good, keep: the crossfade handoff, crumb glides, calm mode stopping all motion, search, the ruler
  line, the frame labels.

## Items, in build order

Two tracks so two builders never share a file: **canvas** (Q-01, Q-02) and **chrome** (Q-03,
Q-04, Q-05).

| #    | Item                       | What changes                                                                                                                                                                 | Size | Risk                                             |
| ---- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------ |
| Q-01 | One ocean view             | First load, the "Ocean" crumb, Reset and the wheel-out floor all end on the same fit (every top-level map whole, with the P-02 margin)                                       | S-M  | Medium. Zoom floor (R-36), "a fit never hands off" |
| Q-02 | The handoff lands on the map | After a wheel handoff the child map is in view, never empty sea; no wrong-scale frame or route during a crumb glide                                                        | M    | Medium-high. Handoff camera (R-32, P-05)         |
| Q-03 | Phone corner controls      | Scale bar, Reset, zoom buttons, ruler hint and "Done measuring" get their own places clear of the minimap and Wander; tap targets at least 40 px                             | S-M  | Low. Placement and CSS                           |
| Q-04 | Small finish               | Sea seams gone; one focus ring for crumbs, Reset and zoom; a Reset icon that reads as "whole map"; a backing behind the places counter; the sound invite hides after a while | S    | Low. Sound logic untouched                       |
| Q-05 | Toggles answer             | Calm mode and the ruler show a short label when switched; arriving by crumb or Reset gives the target frame one soft pulse (none in calm mode)                               | S    | Low                                              |

Not in round 2 (phase 5 reworks them): the place panel (doubled close icon on phones), pin hover
card and labels, search empty state, Browse and Timeline. The picker page stays as is (test-only).

## Questions for Isak (one message, with mocks)

1. **A landscape map on a phone.** Fill the height and pan sideways, or keep the whole map in view
   as today.
2. **A map reveal moment** the first time a player enters a map.
