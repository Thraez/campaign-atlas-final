# R-123 part 3: sound on the endless canvas

Build plan, 2026-12-31. Made by reading only, at `d4a94864` (`one-mark`); nothing was run or listened to.
One branch, `canvas-sound`, cut from `main` once `one-mark` is merged, one PR, one commit per step. Opus. No new dependency.

## What is there now

Works, keep it:

- Nothing plays, and no audio is fetched, before a click (`SoundSettingsProvider`, `audioUnlocked`). Mute, calm mode, a hidden tab and
  a phone call are handled. The OS reduced-motion setting does not silence sound; calm mode does.
- One place at a time: the smallest area under the middle of the screen that fills half of it, or any size at the closest zoom, with
  a dead band against flicker (`selectActiveBed`).
- A newer request beats an older one that is still loading, so two never stay on together (`crossfadeTo`, `requests`).
- The resolver keeps back a map's hidden sounds (own setting, region, fog, hidden ground above). A player build strips names, renumbers
  ids, renames files to a hash, removes their tags, and stores only files that a kept area plays.

Breaks (each read in the code):

1. **Every change of map restarts the music.** `SoundscapeLayer` gets one map. Its last effect calls `crossfadeTo(null)` when the map id
   changes; the new map picks 150 ms later and then loads. The same file on both maps restarts too, after a gap.
2. **The ocean is silent.** `AtlasViewer` mounts the layer only under `activeMap`, and the sound buttons only under `chromeMap`.
3. **The city does not hear the country.** Only the current map's areas count, so a town without music stops its land's music.
4. **A gap at every change, not only between maps.** The old bed fades before the new one is loaded.
5. **A shared identity.** Player ids are `area-0`, `area-1` on _each_ map, and `AudioEngine` compares ids. Only the restart (1) hides this.
   Take away the restart alone and Springs would count as Howling reaches. The engine must go by file.
6. **Fade-outs are cuts.** `linearRampToValueAtTime` runs from the _previous scheduled event_, not from now. After a minute of playing,
   a one-second fade starts almost at zero. The same goes for a first mute. It follows from the Web Audio rules; the tests' mocks
   can't show it.
7. **Loudness steps at a handoff.** The map's volume sits on the master, so it changes the sound that is still fading out.
8. **A turned map** is measured with an upright box (`getBounds`), so its half screen is wrong.

## Decisions

**D1. The rule** (one pure function, `soundAt`):

> Of all sounds in the atlas whose place holds the middle of the screen and fills at least half of it (any size at the closest zoom),
> the one that is smallest on screen plays. If there is none, the ocean's own sound plays, and without one it is silent.

It looks at every map, not at the current one, and measures on the screen. So a handoff, which moves nothing on screen, changes
nothing one hears (ADR-0010: a rule that asks "is this the current map?" is a jump). A deep link sounds the same as zooming there.

- _A place without music keeps what plays_: the music of the land round it still holds the middle, so it goes on, unbroken.
- Out of the last place with music, and with no ocean sound: it fades to silence, as now. Going on for ever would leave a tavern's
  music playing at sea.
- An area of a map **inside another** counts only while the middle of the screen is on that map. Otherwise a generous shape drawn in a
  tavern would play in the street. On top-level maps a shape may reach past the edge, as today (the coast).
- A map with its sounds turned off adds none; what is round it goes on.
- The dead band stays: the last winner holds until 0.85 of the half. That is the one input besides spot and zoom.

**D2. One sound at a time; the ocean's is the base.** A smaller place fades it out, as R-123 says and as the real world does now. When
the place ends it comes back. Not mixed under everything (question for Isak, below).

**D3. Same file, same sound.** The engine goes by `bed.src`. Going between two places with one file does not restart it; only the
loudness glides. This also heals the six copies of the hum.

**D4. Load first, then fade.** The old bed plays until the new one is ready, then both fade over the same second. If the file can't be
loaded, the old one goes on. Leaving to silence fades at once. 1 second and the 150 ms wait stay: music changes when the canvas rests.

**D5. The map's volume goes with its bed**, the player's volume on the master: `min(1, bed.gain ?? 0.7) × (masterGain ?? 0.6)`. The
ocean uses 0.6 for the second, so a hum moved there from a map is as loud as before.

**D6. The ocean has one sound**, in `atlas.yaml`:

```yaml
ocean:
  sound:
    world: astrath-deeprealm # whose _atlas/audio folder holds the file
    visibility: { main: player }
    bed: { src: audio/cavern-drone.ogg, srcFallback: audio/cavern-drone.m4a, gain: 0.5 }
```

- Not a list and no shapes: one sound is what is asked for.
- `world`, because an audio folder belongs to a world and the ocean has none. The alternative, `_atlas/audio/`, needs new routes,
  backup and migration rules for one file.
- No `name`: nothing to leak, and the editor shows the file's name.
- Missing or unlisted visibility is `dm` (ADR-0001). An unknown `world` is a **warning** and the sound does not ship, so an old version
  brought back in History can't end in an atlas that won't open.

**D7. Player output**: `ocean.sound = { bed }` with hashed files, or no `sound` key. No world, no visibility, no note that something is
hidden. The DM build keeps `world`, which the dev server needs for the address.

**D8. The buttons.** Mute and volume stand wherever one is, once sound is on and the atlas has any: else one could not mute the hum at
sea. The _invite_ shows only where something can sound: with an ocean sound everywhere, else on a map that, itself or one round it, has any.

**D9. Phones and calm mode.** While muted or calm no audio is fetched. After unmuting, the place one is at fades in; music from before the
mute may be heard for the moment that takes. Unpacked audio is large (4 minutes is about 90 MB), so besides the playing bed at most 64 MB
is kept.

## Steps

After each: `npm run gate -- --only typecheck:all,lint` and the named tests. The full gate and the review only before the merge.

### 1. The engine: true fades, no gap, by file

`src/atlas/sound/AudioEngine.ts`, `src/editor/panels/ListenButton.tsx`, `src/test/sound/AudioEngine.test.ts`.

- `export interface PlayBed { src: string; srcFallback?: string; gain: number }`; `crossfadeTo(bed: PlayBed | null)`. `ActiveBed.id`
  becomes `key` (= `bed.src`), also in `newestTarget`. `gain` is the final loudness (D5); clamp it to 0..1.
- A small `Fade` for a gain node: it remembers `from, to, start, end`; `to(value, seconds)` works out the value now itself, then
  `cancelScheduledValues(now)`, `setValueAtTime(valueNow, now)`, `linearRampToValueAtTime(value, now + seconds)`. Don't read
  `param.value`, and don't use `cancelAndHoldAtTime`: browsers differ. Use it for beds and master, all three ramps.
- `crossfadeTo`: count the request; `null` fades the active one out; the same key glides to the new gain; otherwise load, leave when
  superseded or failed (**the old one untouched**), then fade out and in at the same `currentTime`.
- `get hasBed(): boolean`. `touch()`: besides `BUFFER_CAP` 4, evict the oldest while the idle buffers are over 64 MB
  (`length * numberOfChannels * 4`), never the active one.
- `ListenButton`: `{ src, srcFallback, gain: bed.gain ?? 0.7 }`, volume by `setMasterGain` as now.

Tests: the outgoing gain is ramped only after the incoming file is decoded; a fade-out 60 s in starts from the full value, one halfway a
fade-in from half; same `src` with another gain starts no source and fetches nothing; a failed load leaves the old one on; A, B while
loading, then A again ends on A with one source; the memory limit. Keep the existing race tests.

Until step 3 let `SoundscapeLayer` pass `{...bed, gain: bed.gain ?? 0.7}`.
**Done when** these and `editor-sound.test.tsx` pass and Listen works in the editor.

### 2. The rule as a pure function

`src/atlas/sound/resolveSoundscape.ts`; new `src/test/sound/soundAt.test.ts`.

```ts
export interface PlacedSound {
  key: string;
  node: MapTreeNode;
  points: Point[];
  bed: PlayBed;
} // key: `${mapId}/${index}`
export interface AtlasSounds {
  places: PlacedSound[];
  ocean: PlayBed | null;
}
export function atlasSounds(tree: MapTree): AtlasSounds;
export function soundAt(
  sounds: AtlasSounds,
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  prevKey: string | null,
): { key: string; bed: PlayBed } | null;
export function canSoundAt(sounds: AtlasSounds, tree: MapTree, view: TreeView): boolean; // D8's invite
```

- `atlasSounds`: walks `tree.byId`, leaves out maps with `enabled === false`, finds a region's points as `prepareAreas` does, and works
  out D5's gain. The ocean's key is `ocean`.
- `soundAt`: `toScreen = multiply(viewToScreen(camera, viewport), placeInView(tree, view, node.map.id))`, once per map; skip a map
  without a place (`null`: another v1 world). Turn the points into screen pixels with `apply`. The middle is `[width/2, height/2]`. For a
  map with `parentId !== null` the middle must also lie in its rectangle's four corners. Coverage and size come from the box on screen
  (`bboxOf`, `rectIntersectArea`), as now.
- `closest`: `camera.zoom >= closestAt(tree, view, camera.center, size) - 0.01`. Not `zoomCeiling`: that is of the current map only.
- Reuse `selectActiveBed` for the choice, with screen boxes. No sized viewport: keep `prevKey`'s sound.
- `turn` comes with the camera, so sizes agree on both sides of a handoff. For equal sizes allow a relative difference of 1e-6.
- Add `sound?: { world?: string; bed: SoundBed }` to `AtlasOcean` (`content/schema.ts`), and to `MapTreeOcean` and `treeOcean`.

Tests, on `deepTree` from `src/test/helpers/deepWorld.ts` (turned maps, four levels), with sounds put on it: isle, town, inn on the
way in; a town without music keeps the isle's; the inn's too-large shape is silent in the street; ocean sound at sea and on an islet
without music; none at all is `null`; a map with sounds off; dead band. **The key test**: for handoffs both ways and one by a pan, take
`nextView` and `viewAfterPan`, and compare `soundAt` just before and after: same key and gain, also with turned maps.
**Done when** they pass. Nothing uses it yet.

### 3. The viewer uses it, everywhere

`SoundscapeLayer.tsx`, `SoundSettingsProvider.tsx`, `SoundControl.tsx`, `src/pages/AtlasViewer.tsx`; delete `readViewport.ts`, `prepareAreas`,
`computeActiveId` and their tests, after moving what they check into `soundAt.test.ts`.

- `<SoundscapeLayer tree view viewHeight turn />`, in `mapTools` **outside** `activeMap &&` and without a key, for both outputs.
  `viewHeight` is the map's or the ocean's height; `turn` is `turnOf(tree, activeMapId)` on v2 and 0 on v1.
- One effect adds the `moveend` and `zoomend` listeners. Keep `tree`, `view`, `viewHeight` and `turn` in a ref written in an effect; a
  change of view only asks again after the 150 ms. **No clean-up when the view changes.** Only unmounting calls `crossfadeTo(null)`.
- Camera: `{ center: fromLatLng(viewHeight, map.getCenter()), zoom: map.getZoom(), turn }`, as in `KeepInReach`.
- Do nothing while not enabled, not unlocked, muted or calm (`useCalmMode`). On coming back ask again.
- After each answer that is still the newest: `setAmbiencePlaying(engine.hasBed)`, but false for `locked`. So "Ambience playing" is not
  said again at every handoff.
- Provider: `mapMasterGain` goes; the master is the player's volume.
- `SoundControl`: always mounted while the atlas has sounds (its dismissed state then survives the ocean). `hasSoundscape`: the atlas has
  any. New `inviteHere`: `canSoundAt` for `chromeMap`'s view; it also gates "Turn the sound back on".

Tests: rewrite `SoundscapeLayer.logic.test.ts` to mount the layer with a fake map and engine: a new view with the same music makes no
second source and never asks for `null`; ocean to map and back; muted or calm fetches nothing, unmuting plays the present place. In
`soundAfterReload.test.tsx` the new props. `SoundControl`: at sea without a sound of its own no invite, but Mute once sound is on.
**Done when** these and `canvas-imports.test.ts` pass (the canvas may not import `atlas/sound/`), and in the test world one goes from sea to
land to town and back by wheel without a restart.

### 4. The ocean's sound in the schema and the build

- `schemaV2.ts`: `OceanSoundV2 { world: WorldId; visibility?: VisibilityValue; bed: SoundBed }`, `OceanV2.sound?`,
  `KEYS.ocean` + `"sound"`, `KEYS.oceanSound = ["world", "visibility", "bed"]`, `readOcean` with the existing `readBed`.
- `v2Model.ts`: `checkVisibility` for it (a campaign that isn't listed is an error, as elsewhere); an unknown world is a warning.
- `resolveCampaign.ts`: `export const oceanSoundShips = (ocean, campaign) => !!ocean?.sound && shipsIn(ocean.sound.visibility, campaign)`.
  Build and editor both ask this one.
- `build-atlas.ts`: take the body of `v2PlayerAudio` (inside the folder, tags removed, hashed, stored only when kept) into a helper that
  takes a list of areas, a folder and a name for messages; the map and the ocean both use it. The ocean passes one area made for the
  occasion and writes `{ bed }` only, or nothing. DM build: `{ world, bed }`. Folder: `sourceById.get(world)?.assetDir`.
  Never put a hidden sound's path in a message that ships.
- `atlasGuard.ts`: a malformed `ocean.sound` is dropped alone, never the ocean.
- Also the ocean's bed in: `playerFiles.ts` `readPlayerAudioRefs` (**else the prune deletes the file**), `dmMapFiles.ts`, and
  `editor-publish/tooBig.ts` ("The sound of the ocean").
- `check-artifact-shape.ts`: `ocean.sound` may have only `bed`, and local files must be named `atlas/assets/audio/<8 hex>.<ext>`.
- `publish/campaignChanges.ts`: take `sound` out of the ocean entry; an entry of its own, `what: "sound"`, name "the ocean", so that the
  publish list doesn't call it "size and water".
- `pwa.ts` needs nothing: it reads every asset path in `atlas.json`.

Tests: `markerWorld.ts` gets an ocean sound with marked file names, `player` in one campaign and `dm` in the other. In the second no
`sound` key, no file, no marker, and no more or fewer files than without it. Schema: good, unknown key, missing `world`, missing
visibility is DM only. Guard, refs, `dmMapFiles`, `tooBig`, shape scan with a planted `world` and a readable file name. A file with a
title tag ships without it. An atlas without `ocean.sound` builds as before (`resolver-site-unchanged`).
**Done when** they pass, and `npm run atlas:build:player` on the test world plus `atlas:check-secrets` and `atlas:check-derived` are clean.

### 5. The editor

- `editor/model/sound.ts`: `setOceanSound(patch | null)`. A new one starts `dm` for every campaign (`perCampaign`), as other sounds do.
  `setOceanSoundVisibility(campaign, value)`.
- `SoundPanels.tsx`: `OceanSoundFold` (it uses `FileField`, `FolderHint`, `ListenButton`, Loudness and `WhoSees` from there), in
  `OceanInspector` after `SeaPanel`. Title "Sound of the sea". With several worlds first a select "From the folder of"; changing it clears
  the file. No worlds yet: a hint. Buttons: Listen (volume 0.6), Remove. Hint: "It plays wherever no other sound does, on land too."
- `world.ts` `worldInUse`: "the sound of the ocean" counts, so its world can't be deleted from under it.
- `history/shown.ts`: compare the ocean without `sound`; the sound is an entry of its own, shown only if `oceanSoundShips`. Else a DM-only
  change reads as one players see. `differs.ts` and `restore.ts`: "size, look or sound".
- `docs/DM_GUIDE.md`, "Add a sound": the sound of the sea, and that a place inside keeps the music round it. In the sound inspector's hint:
  the smallest place wins.

Tests: commands with undo, starts hidden, world in use, saved YAML reads back the same, History (hidden and shown). One panel test: choose
a file, show it to a campaign.
**Done when** they pass and it can be set, heard, shown and removed in the test world's editor.

### 6. Listen, look and write down

- Playtester, Chrome, desktop and 390 x 844: sea, land, town, inn and back by wheel, pinch, breadcrumb and search; drag from land to land;
  mute at sea; reload; calm mode. In the network list: nothing before the click, each file once, nothing while muted, nothing for a hidden
  sound. On a phone `PhoneWelcome` and the invite must fit together in the dock at sea.
- Log the engine's gains over a handoff: no gap, never more than two sources, none left after a second.
- ADR-0010 "Decided while building part 3" (D1 to D9), ADR-0003's schema, R-123's status, `docs/TODO.md`.
- Full gate, a fresh Opus review, merge.

**Done when** all of that holds. A person must still listen once on a real iPhone: say so if nobody has.

### With part 4 (the six lands), not in this PR

In `previews/one-ocean/work/`: put the hum in `atlas.yaml`'s `ocean.sound` (D6) and take the six `deep-hum` areas and the comment above
them out of `world.yaml` (and out of `tools/gen.mjs`). `howling-reaches` and `springs` stay. If the copies are left in, nothing breaks:
the same file goes on (D3).

## Not in it

Several sounds at once, shapes on the ocean, sounds of water by the coast, loading ahead, longer or adjustable fades, and leaving out the
files of a map whose sounds are turned off (they ship today; they are shown to players, only not played).

## For Isak (one question; the plan doesn't wait)

**Does the sea's hum stop in a place with its own music, or go on softly under it?** Default: it stops there and comes back after, as in the
world now and as R-123 says. Under it would mean two sounds at once: a second channel in the engine and one more slider.
