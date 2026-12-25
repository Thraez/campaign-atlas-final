# R-66 Parity: world settings, images, sound, player keys, finder (phase 6)

Status: done (merged 2026-12-25)
Blocked by: R-62 (stacked on its branch)
Size: L
Branch: `phase6-world`
Model: Opus

What the old editor can do and the new one couldn't, on `content-next/` at `/atlas/edit-next`.
Notes, Sync, paste, Preview and Publish are other tickets.

## Parity table

"Now" is where the new editor does the job. Lines marked R-66 were built here.

| Old editor                                                        | Now                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Pins: place, move, coordinates, label, delete                     | Place pin, drag, pin inspector                                           |
| Pins: search and filters, unplaced list                           | Map tree (notes with no place), Place pin's search, Find (R-66)          |
| Pins: colour, shape, kind, when the name shows, importance        | Pin inspector, "Look" (R-66)                                             |
| Pins: zoom at which the name shows                                | Dropped: the player view does not read it                                |
| Pins: nudge buttons                                               | Dropped: drag, or type the coordinates                                   |
| Pins: duplicate to another map, "place next" chain                | Dropped: Place pin takes any note on any map, also one that has a pin    |
| Regions: draw, name, note, colour, points, delete, who sees it    | Hide area, area inspector                                                |
| Regions: fill and line strength                                   | Area inspector (R-66)                                                    |
| Regions: move to another map, duplicate                           | Dropped: the shape means nothing on another map                          |
| Routes: draw, name, travel, speed, colour, dashed, points, delete | Draw route, route inspector                                              |
| Routes: thickness                                                 | Route settings (R-66)                                                    |
| Routes: description                                               | Not built: kept when a file has one. Players never get it                |
| Routes: stop at a pin                                             | Not built: existing stops are kept and follow their pin                  |
| Fog: reveal and cover by shape or circle, edge, clear             | Fog                                                                      |
| Fog: reveal around a pin, an area, a route                        | Fog, "Reveal at once" (R-66)                                             |
| Fog: colour                                                       | Dropped: v2 has no such setting                                          |
| Fog: preview, DM/Player view                                      | "Seen by" in the top bar                                                 |
| Sound: on or off, volume                                          | Map inspector (R-66)                                                     |
| Sound: areas, file, loudness, who hears it, delete                | Sound, sound inspector (R-66)                                            |
| Sound: listen                                                     | New (R-66)                                                               |
| World details: name, credits                                      | World settings (R-66)                                                    |
| Name the months                                                   | World settings (R-66)                                                    |
| Living water                                                      | World settings (R-66): v2 has it per world, not per map                  |
| Manage assets: credit per image                                   | World settings, "Credit each picture" (R-66)                             |
| Manage assets: apply one text to all                              | Not built: type it per picture                                           |
| Map details: images, order, strength, place, size, remove         | "Its picture" in the map inspector (R-66)                                |
| Map details: background, grid, wrap east to west                  | Map inspector (R-66)                                                     |
| Map details: map size                                             | Dropped: the size is the first image's; changing it moves every pin      |
| Map details: image by web address, lock, duplicate a layer        | Dropped: v2 maps use files in the world's folder; undo replaces the lock |
| Scale, zoom range, where a map sits                               | Map inspector, Align                                                     |
| Player keys                                                       | Player keys (R-66)                                                       |
| Ctrl+K palette                                                    | Find (R-66): a button and Ctrl+K                                         |
| Import many maps at once                                          | Dropped: Add map, one at a time                                          |
| Undo, redo, save, conflicts                                       | Top bar; saving is automatic                                             |
| Discard all changes                                               | Dropped with the draft: undo steps back                                  |
| Ruler, minimap                                                    | Not built: the player site has both                                      |
| Help: list of shortcuts                                           | Dropped: every shortcut has a visible control that names it              |
| Category lists, entity editing, Sync, paste, Preview, Publish     | Other phase 6 tickets                                                    |

No "reveal wizard" exists in the old editor; its quick reveals are the fog line above.

## Where things are

- `src/editor/model/`: `world.ts`, `layers.ts`, `sound.ts` (commands), `fogAround.ts`, `gridColor.ts`.
- `src/editor/panels/`: `WorldPanel`, `MapSettings`, `LayersPanel`, `PinLook`, `SoundPanels`,
  `ListenButton`, `KeysPanel`, `FogAtOnce`; `canvas/GridView.tsx`; `shell/Finder.tsx`.
- `scripts/atlas/editor-routes/files.ts` (names of a world's images and sounds, one sound file) and
  `keys.ts` (player keys).
- Find: `finderEntries` in `EditorPage.tsx`, one entry each. A task added to `TASKS` in
  `TaskBar.tsx` is in it by itself.

## Player keys and secret blocks

The v2 build reads `<world>/_dm/character-keys.yaml` and encrypts each secret with its character's
key, per world (`src/test/build/build-worlds-tree.test.ts`). `check-player-secrets` stops a publish
that still holds a secret's plain fields or markers. Neither was changed. The new route serves the
keys to this computer only; the source, notes and files routes never return them.

## Provisional calls (for Isak's look)

1. A picture on a map has no "who sees it": the schema has none. Everyone who sees the map gets it at
   the next publish, so the editor asks first and names the campaigns.
2. A better version of a picture must have the same proportions (1% off is allowed). Others would
   shift every pin.
3. A drawn sound starts hidden. One given to an area is heard by whoever sees the area, at once: the
   schema gives it no say of its own. The panel says who, before it is added.
4. Taking a sound off its area makes it DM only.
5. No upload of sound files: the old editor has none. The panel names the folder to put them in.
6. The keys are not in Undo. They have their own Save button, as in the old editor, whose panel is
   reused with its guards.
7. Git now ignores `_dm/character-keys.yaml` everywhere. It didn't before; none was tracked. So
   git no longer backs keys up; `npm run atlas:backup` does, for `content/` only.
8. A pin's icon is not offered: neither the player view nor the editor draws it.
9. The sea style is not offered: only one exists.
10. The ocean can't be made so small that it cuts off a map that fits now.
11. A grid has at most 150 cells along the map's longest side; finer ones would freeze the page.
12. Areas on the canvas now show their own fill and line strength, as players see them.

## Not done

- The rows marked "Not built" above: a route's stops at pins and its description, one credit for
  every picture, the ruler and the minimap.
- Dropped by my reading of the plan, so worth a look: moving or copying an area or a route, adding
  many maps at once, the list of shortcuts.
- Nothing was looked at in a browser: no dev server was allowed here. The handles on a picture, the
  sound shapes on the map and real playback are untested; the panels have component tests.
- No publish was run on content made with these screens.

## Checked

Automated: `editor-world-settings`, `editor-map-pictures`, `editor-looks`, `editor-sound`,
`editor-keys`, `editor-finder`, `editor-fog-around` (`.test.tsx`), and the new parts of
`editor-store.test.ts` and `editor-v2-routes.test.ts`, all in `src/test/editor/`. Commands are checked
with the build's own rules and resolver.
