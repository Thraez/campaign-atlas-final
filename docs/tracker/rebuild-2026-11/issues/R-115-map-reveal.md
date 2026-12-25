# R-115 A map reveals itself the first time

Status: in progress. Version A is built (2026-12-25, Isak chose it); review, gate and merge are left
Blocked by: nothing
Size: S (mock), then M
Branch: `map-reveal`
Model: Opus

## Built (2026-12-25)

- **The list:** `src/atlas/visited/seenMaps.ts`, key `atlas-maps-seen-v1`, per campaign, in memory where storage is blocked.
- **The moment:** `src/atlas/canvas/useMapReveal.ts` holds the timing, the skip and calm mode. `MapPictures` in
  `CanvasLayers.tsx` draws it, the looks are in `src/index.css`. `AtlasCanvas` reveals only with its `seenMaps` prop,
  which `AtlasViewer.tsx` gives it, so every way in has it and the editor has none.
- **The paper fades, not the pictures** (differs from step 3). The chart paper lies over the pictures until all are in,
  then fades in 0.9 s. It looks the same as the mock, and several pictures or a small copy need nothing extra to fade as one.
  A picture without a small copy shows once decoded, as before. `PICTURE_FADE_MS` is untouched.
- **Zooming in:** the name comes 0.3 s after the last input. Input before that is part of the zoom and doesn't skip.

Seen in headless Chrome on a player build of the made-up atlas, with bigger pictures (one of 6000x4000, one map with three
pictures): a click on the ocean, a frame, a pin, search, a link, zooming in; Back and Forward, a reload; a slow connection;
calm mode before and halfway; the device's less motion; five kinds of skip, each doing its own job; 390x844, 844x390 and
1440x900, with a story strip open. Under fog only paper and sea, at eight moments of the fade, on phone and computer.

With the processor slowed 4 times the fade kept drawing, with a longest stop of about 0.08 s on the biggest map. The same map
opened as before, without the reveal, stops as long or longer. That is a computer without its graphics card, not a phone.

Open:

- Look at it on a real, middling phone.
- The small overview map in the corner (computer only) shows the whole map while the big one still fades in, as it always has.
- A link opened in a background tab may play the moment before the player looks.

## Why

Finding a new map is a big moment for a player, but today it looks like any other click. A short moment of its own
makes the place feel found. The DM does nothing for it. It is a "Could" in `docs/RELEASE.md`: 1.0 can ship without it.

## What is there today (read in the code, not tried in a browser)

- **Ways in.** `enterMap` (`src/pages/AtlasViewer.tsx:792`), a click on a frame (`onCanvasEnterMap`, 683), a pin that
  opens a map (`pinWays`), search and links. A click on a frame fits the new map with no flight. Zooming in also
  enters, through `onCanvasViewChange` (679), and the old picture fades out over the new one in 250 ms
  (`src/atlas/canvas/HandoffCrossfade.tsx`, `handoffGhost.ts:20`).
- **Pictures.** A map starts as a drawn sheet of chart paper. Each picture fades in over it in 250 ms when loaded, or
  at once with less motion or during a zoom entry (`src/atlas/canvas/pictureReveal.ts:22` and `38`).
- **Memory.** "Places opened" is a list of notes, not maps (`src/atlas/visited/visitedPlaces.ts:10`). It is kept per
  campaign in the browser (`playerKey`, `src/lib/playerScope.ts:36`). Nothing remembers which maps were entered.
- **Calm.** `useReduceMotion()` covers calm mode and the device's setting (`src/hooks/use-reduce-motion.ts`).
- **Sound.** Nothing plays before the player's first tap (`src/atlas/sound/SoundscapeLayer.tsx:35`).
- **Fog.** The build makes fogged parts of the picture transparent (`scripts/atlas/redactFogMap.ts`) and leaves out
  fogged pins (`projectMapForPlayer.ts:37`). So the player's browser should have nothing hidden to flash.

## Three versions

Time 0 is when the map's pictures have loaded. Loading itself gets no longer.

**A. The chart fills in (recommended).** The paper is there, pins on it. The map comes up slowly like ink, and its
name shows, then goes. It is today's fade, made longer once, so there is little new to draw.

```
0 ms              450 ms            900 ms            2200 ms
+-------------+   +-------------+   +-------------+   +-------------+
| .  .  .  .  |   | . /\ .  ~~  |   |  /\/\   ~~~ |   |  /\/\   ~~~ |
|   o     o   |   |   o     o   |   |   o     o   |   |   o     o   |
|             |   |  MAP NAME   |   |  MAP NAME   |   |             |
+-------------+   +-------------+   +-------------+   +-------------+
paper and pins    half there        map all there     name gone
```

**B. Name and glow.** The map comes in as today. Its edge glows once, as after Reset (`ArrivalPulse.tsx:31`), and
the name shows. Safest and smallest, but it greets the player more than it reveals the map.

**C. The mist parts.** Mist covers the map and opens from the middle (0 to 1500 ms). The most dramatic, but not
advised: players would mix it up with real fog, and moving mist over a big picture is heavy for a phone.

```
B  0 ms: map, edge bright, name  ->  800 ms: edge normal, name  ->  1600 ms: map only
C  0 ms: [#########]             ->  700 ms: [###   ###]        ->  1500 ms: [ map ]
```

## Rules for A

- **Once** per map, campaign and browser. A new list, `atlas-maps-seen-v1`, stored through `playerKey` like visited
  places. A map counts as seen when the moment starts, so skipping counts. If storage is blocked, once per page visit.
- **Skipping.** Any tap, key, wheel or drag shows the whole map at once and still does its own job. Nothing in the
  moment catches taps. Input while the map is still loading cancels it too, and the map counts as seen.
- **Zooming in.** The crossfade stays as it is. Only the name shows, once the zoom has stopped.
- **Calm mode or less motion:** nothing at all, no name either. The map still counts as seen. Turning calm mode on
  halfway ends it.
- **Fog.** Only fade what the player build already draws. Never load another picture, count or name hidden things, or
  draw anything new over fog. The name is the one the player's atlas has.
- **Phones.** Animate only opacity: no blur or masks. The name must not cover the strip or the buttons.
- **Sound:** none of its own; the map's sound starts as today.

**Out of scope:** the old map view (v1), the ocean, the editor, a DM setting, new sounds, a replay button, and
a new reveal when fog is lifted later.

## Steps

1. A throwaway mock of A and B on the made-up atlas, for phone and computer. Isak picks. Stop here until then.
   The mock is ready: `docs/tracker/rebuild-2026-11/assets/R-115-mock.html` (open it in a browser; invented map).
   It shows Cinzel only if the computer has it installed, else Georgia, because the file loads nothing from outside.
2. The seen list, beside `visitedPlaces.ts`, with its tests.
3. The longer fade in `pictureReveal.ts`, asked for by the canvas, with the skip. A map can have several pictures, and
   some show a small copy first: they must fade as one. `PICTURE_FADE_MS` also times other steps in `CanvasLayers.tsx`.
4. The name, then the zoom entry. Turn it on in `AtlasViewer.tsx` for every way in. Write it in `docs/RELEASE.md`.

## How to test

- Unit: the list per campaign, blocked storage, once only, each kind of skip, calm mode before and halfway.
- Browser, made-up atlas: each way in, a reload, Back, a slow connection, a map with fog, a story strip open.
- Fog: screenshots during the fade show nothing in the fogged part but paper or sea.
- A middling phone: no visible stutter on the biggest map.

**Done when** Isak agreed to the mock, the rules hold on phone and computer, and `docs/agents/workflow.md` is met.

## Questions for Isak

1. A, B or C? **A.** B if the mock of A feels slow.
2. Is 0.9 seconds for the map, and 2.2 for the name, right? **Yes**, judge it in the mock.
3. Should players who already know the maps see it once after the update? **Yes.** We can't tell which maps they saw.
4. A second browser or phone shows it again. Fine? **Yes.** Nothing about players leaves their device.

Guesses: the size, the timings, and that a longer fade stays smooth on a phone. The mock and step 3 must show it.
