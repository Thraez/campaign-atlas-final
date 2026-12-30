# R-123 part 2: plan

I read the code but ran nothing. The numbers marked "first choice" are guesses to tune.

## Decisions

1. **Rank comes from the existing `pin.priority` (0 to 10).** 7 and up is big, 4 to 6 medium, below 4 small. It is already in the schema, build and presets, so there is no new field, marker or migration.
2. **Automatic rank is worked out in the browser.** It is the preset's rank, raised one step if the pin has `opensMapId`, or its note is a map's own note (`noteOfMap`). An explicit priority is never raised. Never bake a rank at build time: a raise caused by a hidden map would be a hint.
3. **When a name stands depends only on zoom.** Sizes on screen are fixed and the ground is rigid, so each pair stops overlapping at one computable scale. This gives no flicker, no work while panning, and the same answer on both sides of a handoff.
4. **Pins become our own elements, placed from the scene in screen pixels, as `SceneLayer` does with pictures.** Leaflet markers live in the view's pixels, are rebuilt at a handoff, and round differently in each view.
5. **Areas, routes and grid stay react-leaflet shapes, keyed by map id.** Their positions come through `placeInView`, as `SceneMarks` does now. A handoff updates paths instead of remounting them.
6. **A parent's things go as a child's picture covers them.** No rule may ask "is this the current map?".
7. **v1 atlases keep `PlacementMarkers` and `WrappedWorld`. The editor keeps its draggable `MapItems`.** The editor gets map-name placement and the size setting, not neighbours' pins.
8. **No new dependency.**

## When things show

All relative to a map's `leave` zoom (first choice). Everything is whole at `leave`, the lowest zoom at which that map can be the current one.

| Rank   | Starts at    | Fade       |
| ------ | ------------ | ---------- |
| Big    | leave − 1.25 | 0.25 level |
| Medium | leave − 0.6  | 0.25       |
| Small  | leave − 0.25 | 0.25       |

- Multiply by the map's `picture`. With `leave = -Infinity`, always shown. With reduced motion, a step.
- A pin inside a child's rectangle fades by `1 − child.picture`.
- Rank delays a mark only below `leave`. Marks never hide for overlap, so no place becomes unfindable.
- `labelMode` keeps its meaning: `always` goes first but still gives way to a name already placed; `hover` and `never` never stand.

## Pure functions

`src/atlas/pins/rank.ts`

```ts
type Rank = "big" | "medium" | "small";
rankOf(priority: number): Rank
pinPriority(type, override, leadsToMap: boolean): number
RANK_PRIORITY = { big: 9, medium: 5, small: 2 }
```

`src/atlas/canvas/names.ts`

```ts
interface NameSpot {
  key; mapId; at: Point /* ocean px, or root px without an ocean */;
  box: Box /* px round the point */; mark?: Box;
  priority; mode; from: number; to: number /* log2 screen px per ground px */;
}
/** Largest scale at which a and b still overlap; 0 never, Infinity always. */
lastOverlap(a: Box, b: Box, dx: number, dy: number): number
/** The zoom from which each name stands; Infinity: only on hover. */
nameStarts(spots: NameSpot[]): Map<string, number>
pinSeen(rank, zoom, leave, step): number
```

- **`lastOverlap`**: on each axis the overlapping scales form an interval. Intersect the two and take the upper end. Rotate `at` by the screen turn first.
- **`nameStarts`**: sort `always` first, then priority, outer map first, key. For each placed `j` better than `i`, with `end = min(lastOverlap, to_j)`: if `start_j < end`, then `start_i = max(start_i, end)`. If `start_i >= to_i`, it is Infinity. Also test against `j`'s mark.
- **`to`** is the scale at which a covering child's picture is whole. For a map's own name it is where the name has gone.
- **Skip pairs of maps** whose padded boxes don't meet at the later `from`. For `wrapX`, also test at ± the width.
- Compute for the whole atlas once per screen size, font load and turn, in 8 ms slices, near maps first. No names until ready.

`scene.ts`

- `SceneMap` gains `zoom`, `leave`, `covered` (share of the screen under its children's visible pictures) and `detail = picture * ramp(zoom, leave−1, leave−0.1) * (1 − ramp(covered, 0.5, 0.95))`.
- A top map's name must go at the same zooms whichever view one is in. Today `SceneMarks` drops it at once by `roundAbout`, which is the title that pops.

`src/atlas/canvas/panBack.ts`

```ts
panBack(maps: Box[], viewport, keep = 80): [number, number] | null
```

## Files

- **New `canvas/PinLayer.tsx`.** One portal root in the marker pane, holding a `role="group"` per map and memoised pins keyed `mapId/placement key`.
  - No view, camera or zoom in React props. The name sits inside the pin's element. The root counters the map pane's offset. Pins are rewritten only when zoom or turn changes, so a pan writes nothing per pin.
  - `SceneLayer` drives it by ref from `layout`, `moveTo`, `paint` and `onZoomAnim`, so `sceneFor` runs once. Pins carry `leaflet-zoom-animated`; the root does not scale.
  - Take from `PlacementMarkers`: groups, `measureLabels`, nearest-pin press, discovery class (passed in).
  - Reproduce what `L.Marker` gave: ignore a click after `map.dragging.moved()`; stop the click reaching the map; Enter and Space; `title`; z-order by y; rise on hover; pan into view on focus.
- **`pinIcon.ts`**: export the HTML builder and share it.
- **New `map/MapShapes.tsx`**: the `shapes` part of `WrappedWorld`, taking a place matrix. `WrappedWorld` uses it with identity.
- **`SceneLayer.tsx`**: `Cast` gains `detail`, and it renders `renderMap?.(node, place)`. Write the opacity on each path; `pointer-events: none` below 0.5. Keep `stackBySize` across maps: areas, then outlines, then routes.
- **`SceneMarks.tsx`**: keeps outlines and clicks. Names move to `PinLayer`, which draws every scene map's name, also the current one's. Hover and pressed classes go on by id.
- **`AtlasCanvas.tsx`**: new optional `pins` (data and handlers) and `renderMap`.
- **`AtlasViewer.tsx`**: supplies both for v2, plus the chrome work in step 5.
- **`editor/panels/PinLook.tsx`**: "Importance" becomes **Size on the map: Automatic (Medium) / Big / Medium / Small**, always shown. Add `priority` after `diffPinOverride`, which would drop a choice equal to the preset. "Automatic" removes it. An old number shows as its band and stays until changed.

**Player safety:** use only `project.placements`, `tree` and loaded notes. Log no counts.

## Clicks, keys, screen readers

- **A pin in a map one isn't in:** its story opens and the camera stays. Today `openEntity(id, false)` on the ocean **jumps into the note's map** (`resolveDeepLink` with no map id). Add `stay: true`, which never switches. On a phone, `clearOfSheet` needs the spot converted with `placeInView`.
- **A pin that opens a map** enters it, from anywhere.
- **Hover card:** `opens` and `peekExtraHeight` must look at the hovered pin's map, not `placementsOnMap`.
- **Tab order:** only the current map's pins, highest priority first. Other groups get `aria-hidden` and `tabindex="-1"`, updated when idle after a handoff, never on a focused pin. The current map's off-screen pins stay in the page.

## Removing the 100 to 200 ms

1. Mount a pin half a level before its rank shows, 20 at a time when idle, unseen. Unmount only at rest, one level below that.
2. Cap at 600 pin elements, wrap copies included, largest map on screen first, then rank. The 40-map cap stays.
3. At a handoff, `PinLayer` renders no pin.
4. The page itself also renders inside `flushSync`. Give breadcrumb, legend, minimap, credits, panel and `placementsOnMap` a `useDeferredValue(activeMapId)` and `memo`. Extract the corner chrome so inline closures don't defeat the memo.

## Lost at sea

After a drag (with its inertia) or an arrow-key pan, if no top-level map is within reach, slide the smallest distance that puts 80 px of the nearest on screen. Jump with reduced motion. Clear `armed` first. Never after a zoom, during a glide, or in a loop. No button, no new UI.

## Steps

**1. Rank and `PinLook`.**

- Tests: every preset; raised when it opens a map; explicit wins; an unshipped `opensMapId` does not raise; choosing the preset's own rank is stored.

**2. `panBack`.** Independent, quick win.

- Tests: in reach gives null; nearest of two; turned box; no handoff afterwards.

**3. `names.ts` and scene fields.** Pure, nothing drawn yet.

- Property test: for random spots at 200 scales, no two standing names overlap, and names never go away on zooming in, except when covered.
- `deepTree`: `detail`, pin and name values equal just before and after every handoff, both ways.

**4. `PinLayer` in the v2 viewer, and the map names.**

- Extend `scene-layer.leaflet.test.tsx`: the same pin elements before and after each handoff, moved ≤ 0.1 px, no new nodes; neighbours' pins after a drag; child pins before entry.
- Click, Enter, drag then release, ruler on, tab order, `stay` from the ocean.
- Port the v2 cases of `pinPress`, `pinLabels` and accessibility tests.

**5. Shapes and chrome.**

- Shapes per map: same path elements across a handoff; clicks reach child outlines over areas.
- Legend, minimap, scale bar, credits and "map: zoom in" hint follow a **settled view**: change 200 ms after movement stops, then a 200 ms cross-fade (none with reduced motion).
- Until then the scale bar works from the settled map's scene zoom, and the minimap is frozen.
- Test: nothing in the chrome changes in the handoff's commit.

**6. Measure, tune, ADR-0010 and ticket.** Run the gate and safety scans, and look on a real phone.

Each step can be its own commit. Steps 3 and 4 may share one.

## Measuring

- Fixture: `scripts/dev/scaleWorld.ts` or the deep test world with 200 pins per map, four levels, one map turned, one wrapping.
- Headless Chrome, CPU slowed 4x, 1440x900 with the wheel and 390x844 with a pinch. **Fresh page each time**, five runs, median.
- Record animation-frame gaps, long tasks, and marks round `reportView`'s `flushSync`.
- Targets: ≥95% of frames under 25 ms, also on the first zoom in; no handoff frame over 50 ms; no pin elements created in a handoff.
- Screenshots either side of each handoff, now with chrome, pins and names: under 1% changed.
- If 600 transforms per frame are too slow, lower the cap before anything cleverer.

## Leave out

- Moving names to free spots, curved names, clustering.
- Names for areas and routes.
- Tabbing through neighbours' pins.
- Changing the current map by dragging: address, music and history would flip at borders.
- Editor pins of other maps, v1 changes, WebGL, sound (part 3).

## Risks

- Names wait for fonts: measure after `document.fonts.ready`, and again on change.
- `covered` uses straight boxes, so a turned child fades its parent's areas slightly early or late. Still smooth.
- The other agent is editing fog and `resolveCampaign.ts`. This plan touches neither.

## Owner's taste (defaults let the build go on)

1. How early do a land's pins show from outside? **The table above.**
2. Which kinds are big? **Capital, region, monument, player base, and settlements or other medium pins that open a map.**
3. Should people, shops and items ever show their name without pointing? **No, as today.**
4. Lost at sea: slide back, or a "Back to the maps" button? **Slide back.**

### Critical Files for Implementation

- src/atlas/canvas/scene.ts
- src/atlas/canvas/SceneLayer.tsx
- src/atlas/canvas/SceneMarks.tsx
- src/atlas/map/PlacementMarkers.tsx
- src/pages/AtlasViewer.tsx
