# R-108 A big world on a middling phone

Status: done (merged 2026-12-25)
Blocked by: none
Size: M
Branch: `big-worlds`
Model: Opus

The release asks for speed on a middling phone with real maps, measured. R-91 did the ocean and crowded maps. This
measures the whole way a player goes and fixes the two waits that stood out.

## Built, and where it is

**Browse shows its first cards at once** (`src/atlas/browse/CardList.tsx`)

- An atlas of up to 300 notes drew every card before the page showed. Now the first 24 come with the page and the
  rest by themselves, a part at a time, with the browser free in between. Beyond 300, cards still wait for scrolling.
- Every card of such an atlas is still on the page a moment later, so the browser's own search finds it.

**The first picture of a fogged world is lighter** (`scripts/atlas/build/smallMap.ts`)

- The small copy of a fogged map must stay a PNG: WebP puts colour under the fog, also without loss (tried here:
  almost every fogged pixel had some). With every colour kept it was 2.2 MB here, and 7.8 MB for a painted map of
  the repository. It now has at most 256 colours, scattered so that no bands show: 0.6 MB and 1.5 MB.
- Only the colours come from that step. How much each pixel shows is taken from the redacted picture, and a pixel that
  shows nothing is zeroed again. The scans read the copy as before.
- The whole picture is as it was, without loss, and comes over the copy when a player opens the map.

## Measured

`scripts/dev/generate-scale-world.ts --worlds 1 --maps 8 --notes 300 --pins 310 --crowded 160 --routes 20 --areas 40
--campaigns 2 --secrets 6 --pictures 30 --bigMaps 1`, then changed by hand: a different note for each pin on the
crowded map, three sounds, and fog along two edges. Players see 246 notes, and 149 pins on a map of 8192 x 6144.

Headless Edge, 375 x 700, touch, processor slowed four times, 1.2 MB/s with 100 ms delay, a new profile for each run,
the site from this computer with gzip and ETag. Before and after took turns. Other work ran on the computer: **read
the figures as rough.** Lowest to highest, before 4 runs, after 3 (a fourth ran out of time and is not counted).

| What                                   | Before         | After          |
| -------------------------------------- | -------------- | -------------- |
| First paint                            | 1.9 to 2.6 s   | 2.2 to 2.5 s   |
| **Largest paint: the map is there**    | 3.7 to 4.2 s   | 2.5 to 2.6 s   |
| Longest block while loading            | 0.31 to 0.58 s | 0.41 to 0.50 s |
| **Loaded for the first view**          | 2.8 MB         | 1.1 MB         |
| Tap on the map to its first pins       | 0.5 to 0.7 s   | 0.4 to 0.6 s   |
| Tap on the map to all 149              | 0.7 to 1.0 s   | 0.7 to 0.9 s   |
| Panning there, 95 of 100 frames within | 9 to 24 ms     | 8 to 19 ms     |
| Panning, slowest frame                 | 54 to 138 ms   | 53 to 104 ms   |
| Zooming with the button, 95 of 100     | 45 to 99 ms    | 44 to 219 ms   |
| Zooming with the button, slowest       | 284 to 337 ms  | 298 to 404 ms  |
| Zooming with two fingers, 95 of 100    | 63 to 93 ms    | 72 to 131 ms   |
| Search opens                           | 0.5 to 0.6 s   | 0.5 to 0.8 s   |
| Slowest letter typed in it             | 0.10 to 0.15 s | 0.13 to 0.24 s |
| **Tap on Browse to its cards**         | 1.2 to 1.5 s   | 0.6 to 1.1 s   |
| **Longest block there**                | 0.52 to 0.63 s | 0.14 to 0.25 s |

Only the bold rows were changed; the others moved with what else the computer did. Frames are counted without a real
screen, so they show pauses, not how smooth it looks.

Earlier runs had a stall now and then. That was the test browser: Edge put ad blockers into the new profile. The runs
above have extensions off.

## Pins are not grouped

- Panning the crowded map is smooth, so speed doesn't ask for it.
- Zoomed out, 60 of the 140 pins on screen lie within 8 px of another. After one press on "+" it is 10 of 79, after
  two none. A tap on the middle of any pin finds that pin at all four zoom steps tried (R-91's rule).
- A crowded map looks full on a phone when it opens, but nothing on it can't be reached.

## Checked

- `src/test/browse/CardList.test.tsx`: the first cards at once, the rest in parts, and none left waiting when the page
  is left.
- `src/test/build/small-map-copies.test.ts`: the copy is less than half as heavy as with every colour; nothing shows
  or keeps colour at any pixel under fog; the scans still find a planted copy.
- The fog scan on the store of the big world, and the picture scan on its site.

## Known limits

- The whole picture of a fogged map of this size is 20 MB, some 17 seconds on this line. The copy stands in meanwhile.
  It has to be without loss (labels, fog), so a lighter one is Isak's decision.
- A picture of 8192 x 6144 takes some 200 MB of a phone's memory once shown. Not measured, and no real phone was used.
- The measuring script was not kept: it is long and leans on Edge.
