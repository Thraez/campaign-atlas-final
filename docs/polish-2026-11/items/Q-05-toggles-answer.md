# Q-05: Toggles answer

Two small answers from the map. Switching calm mode or the ruler shows a short label, and arriving
somewhere by a breadcrumb or Reset gives the frame you land on one soft pulse. Checked on the
`atlas:publish:next` build served by `atlas:serve:next` (Lantern Road: Ocean, Quessaly, Oskmark), with
the service worker and caches cleared, at 1440x900 and 375x812. Shots:
`docs/polish-2026-11/shots/q05-*.jpg`.

## 1. Toggle label

- **Change (`src/atlas/ViewToggleNotice.tsx`, new):** a label in the map's notice dock
  (`MapNoticeDock`) that says "Calm mode on", "Calm mode off", "Ruler on" or "Ruler off". It is the
  dock's first child in `AtlasViewer.tsx`, so it sits above the other notices and moves none of
  them. It goes by itself after `TOGGLE_NOTICE_MS` (1.8 s), fading in and out
  (`.atlas-toggle-notice` in `src/index.css`). One at a time: a new switch replaces the label and
  restarts its clock. Nothing on first load. `role="status"`, so screen readers hear it.
  `pointer-events: none`, so it never takes a tap.
- **Calm mode:** the fade is `animation: none` under calm mode and `prefers-reduced-motion`; the label
  just appears and goes. (The global calm rule only shortens animations, which with `both` fill would
  leave the label at its last, invisible frame.)
- **Wording:** "Ruler on", not "Ruler on — tap two points". The ruler already shows its own hint
  ("Click or tap two points to measure") and a "Done measuring" button while it is on, so the label
  doesn't repeat it.
- **Checked:** in the browser, desktop: the label sat at 764,798 (72x30), right-aligned above the
  bottom row, well away from zoom (10,71) and Reset (10,145); "Calm mode off" was gone after about
  1.8 s; only one label at a time. Phone: "Ruler on" at 291,706 and "Ruler off" at 292,700 (71x30),
  bottom right above the Wander row (y 738), clear of zoom (12,73–153), Reset (10,165), the
  "Done measuring" pill and the "map: zoom in" hint. Shot: `q05-label-phone.jpg`.
- **Phone, calm mode and the ruler from the menu:** both switches live in the menu drawer there. The
  calm row already says On/Off. The label shows as the drawer closes (the ruler row closes it), so
  part of its 1.8 s is spent behind the closing drawer. Seen: the label was present while the drawer
  was still open and had gone shortly after. Turning the ruler off with "Done measuring" shows the
  whole label.

## 2. Arrival pulse

- **Design (`src/atlas/canvas/ArrivalPulse.tsx`, new):** when a breadcrumb or Reset glide lands,
  the frame you land on gets one pulse: its outline brightens to 0.9, widens from 2 to 10 px and
  fades, with a faint fill (0.07 at the peak), over `ARRIVAL_PULSE_MS` (800 ms,
  `.atlas-arrival-pulse` in `src/index.css`). In a map that is the map's own edge. On the ocean
  (the Ocean crumb, or Reset there) it is every top-level map the fit lands on. The colour is the
  label parchment (`#f4ead2`). It is not interactive and has `pointer-events: none`.
- **When:** `ArrivalWatch` reads the canvas's glide flag (`GlideControl.flying`, set only around
  `runGlide`'s fly call). A move that starts with the flag set is the glide; the moveend that ends
  it is the arrival. Every other move starts with the flag clear: a user zoom or pan, a wheel
  handoff, a settle, and the cut a crumb up the tree makes before its glide. Any pointer, wheel,
  touch or key input on the map drops the arrival, so a glide the user stops never pulses. Calm mode
  and the OS setting glide nowhere and draw nothing (`AtlasCanvas` doesn't mount the pulse, and the
  CSS hides it too).
- **Order dependency:** `ZoomHandoff` clears `flying` in its own zoomstart listener. So
  `ArrivalWatch` is mounted just before `ZoomHandoff` in `AtlasCanvas`, and keeps one listener for
  the canvas's life, which Leaflet calls first. Leaflet then fires movestart straight after that
  zoomstart, by which time the flag is clear; the watch keeps the zoomstart's reading for that
  paired movestart. Nothing in `ZoomHandoff`, `OceanZoomLimit` or `MapZoomSettle` changed: the watch
  only reads the flag.
- **Bugs found in the browser (fixed, tests now cover them):**
  - The first version read the flag again on movestart and so never pulsed in a real browser. The
    test map didn't fire movestart; it now fires zoomstart then movestart, like Leaflet.
  - The pulse's class and `interactive: false` were in `pathOptions`. react-leaflet passes those to
    `setStyle`, which ignores both, so the pulse had no look and caught clicks for 800 ms. They are
    now props on the `Polygon`, and the test checks them.
- **Review fixes (Opus review of 106d4e62):**
  - Calm mode turned on mid-pulse hid the pulse but kept it, so turning calm off later on the same
    view replayed it with nothing having arrived. The same happened when calm turned on during a
    glide (the flight carries on and still lands). Now `AtlasCanvas` clears the pulse whenever
    reduced motion is on, and an arrival under reduced motion sets nothing.
  - A resize mid-glide could count as the landing. `KeepCanvasSized` calls
    `invalidateSize` (then with `pan: false`; since R-123 the middle stays) whenever the canvas container changes size (the side panel,
    the phone drawer, a rotation), and Leaflet then fires `move` and `moveend` with no `movestart`.
    The real landing of a glide (`flyTo` and `flyToBounds`, the only calls the glide makes) always
    fires zoomend and then moveend (`_moveEnd(true)`). The watch now takes only a moveend that
    follows the flight's zoomend, so a resize's lone moveend leaves the flight in the air and the
    real landing still pulses.
  - Both have tests that failed before the fix: arrive, calm on, calm off, no pulse; calm on during
    the glide, land, calm off, no pulse; move, moveend and resize mid-glide, no pulse, then the
    landing pulses.
- **Player safety:** the pulse draws only the outlines of maps already on screen (the map being
  viewed, or the placed top-level maps on the ocean); it reads nothing DM-only.
- **Checked in the browser (desktop):** Reset on the ocean and in Quessaly, the Ocean crumb from
  Quessaly and the Quessaly crumb from Oskmark each pulsed once, after landing, and the pulse was
  gone within a second. Entering a map by a click, the zoom buttons and a wheel handoff from Quessaly
  out to the ocean did not pulse. Calm mode: Reset cut to the fit with no pulse. The pulse boxes
  matched the map frames exactly. Phone: Reset on the ocean pulsed both maps, boxes on the frames,
  `pointer-events: none`. Shot at the peak: `q05-reset-pulse-desktop.jpg`.
- **Not seen moving:** the browser pane was hidden during the check and ran at about 3 frames a
  second, so the fade was checked by seeking the animation by hand (0, 240, 500, 790 ms: stroke
  opacity 0, 0.9, 0.32, 0; width 2, 4, 7.9, 10 px), not watched in real time. Whether 800 ms and
  the 0.9 peak feel right is a look to take.

## Tests

- `src/test/atlas/ViewToggleNotice.test.tsx` (4): nothing on first load; ruler on and off labels,
  `role="status"`, gone after `TOGGLE_NOTICE_MS`; calm on and off labels; one at a time, and a
  replacement restarts the clock.
- `src/test/canvas/arrival-pulse.test.tsx` (11): Reset pulses once the glide lands and the pulse goes
  by itself (and is click-through, with its class); a crumb up the tree pulses on landing, not on
  the cut; the Ocean crumb pulses every placed map; none in calm mode; none on a plain zoom or pan
  or a camera change without a glide; none on a wheel handoff; none when the user stops the glide
  (a drag, a wheel); a stale pulse never comes back when its view returns; no replay after calm
  mode turns on and off; a resize mid-glide is not the landing. The movestart and
  click-through fixes each turned tests red first.

## Visible changes beyond the two

- None outside the label and the pulse.

## Not checked

- A real phone, Safari and Firefox; v1 maps (the label is in the shared viewer, the pulse is v2
  canvas only).
- The pulse at real frame rate (see above).

## Gate

`npm run gate -- --only typecheck:all,lint,format:check` passed (lint: 15 warnings, all from before).
Related suites (canvas, atlas, pages, accessibility labels, reduce motion, region ruler): 72 files,
1125 tests passed. `seedWorld.test.ts` fails 2 tests on this branch and also with these changes
stashed, so it is not from Q-05.
