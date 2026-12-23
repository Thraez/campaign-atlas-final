# R-66 Parity: world settings, images, sound, player keys, finder (phase 6)

Status: in-review
Blocked by: R-62 (stacked on its branch)
Size: L
Branch: `phase6-world`
Model: Opus

What the old editor can do and the new one couldn't, on `content-next/` at `/atlas/edit-next`.
Notes, Sync, paste, Preview and Publish are other tickets.

## Parity table

"Now" is where the new editor does the job. Lines marked R-66 were built here.

| Old editor                                                            | Now                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Pins: place, move, coordinates, label, delete                         | Place pin, drag, pin inspector                                                             |
| Pins: search and filters, unplaced list                               | Map tree (notes with no place), Place pin's search, Find (R-66)                            |
| Pins: colour, shape, kind, when the name shows, priority, zoom        | Pin inspector, "Look" (R-66)                                                               |
| Pins: nudge buttons                                                   | Dropped: drag, or type the coordinates                                                     |
| Pins: duplicate to another map, "place next" chain                    | Dropped: Place pin takes any note on any map, also one that has a pin                      |
| Regions: draw, name, note, colour, points, delete, who sees it        | Hide area, area inspector                                                                  |
| Regions: fill and line strength                                       | Area inspector (R-66)                                                                      |
| Regions: move to another map, duplicate                               | Dropped: the shape means nothing on another map                                            |
| Routes: draw, name, travel, speed, colour, dashed, points, delete     | Draw route, route inspector                                                                |
| Routes: thickness, description                                        | Not built: kept when a file has them. Players see a route's thickness, not its description |
| Routes: stop at a pin                                                 | Not built: existing stops are kept and follow their pin                                    |
| Fog: reveal and cover by shape or circle, edge, clear                 | Fog                                                                                        |
| Fog: reveal around a pin, an area, a route                            | Fog, "Reveal at once" (R-66)                                                               |
| Fog: colour                                                           | Dropped: v2 has no such setting                                                            |
| Fog: preview, DM/Player view                                          | "Seen by" in the top bar                                                                   |
| Sound: on or off, volume, areas, file, loudness, who hears it, delete | Sound, map inspector (R-66)                                                                |
| Sound: listen                                                         | New (R-66)                                                                                 |
| World details: name, credits                                          | World settings (R-66)                                                                      |
| Name the months                                                       | World settings (R-66)                                                                      |
| Living water                                                          | World settings (R-66): v2 has it per world, not per map                                    |
| Manage assets: credit per image                                       | World settings, "Credit each picture" (R-66)                                               |
| Manage assets: apply one text to all                                  | Dropped: it overwrote credits by accident too easily                                       |
| Map details: images, order, strength, place, size, remove             | Map images (R-66)                                                                          |
| Map details: background, grid, wrap east to west                      | Map inspector (R-66)                                                                       |
| Map details: map size                                                 | Dropped: the size is the first image's; changing it moves every pin                        |
| Map details: image by web address, lock, duplicate a layer            | Dropped: v2 maps use files in the world's folder; undo replaces the lock                   |
| Scale, zoom range, where a map sits                                   | Map inspector, Align                                                                       |
| Player keys                                                           | Player keys (R-66)                                                                         |
| Ctrl+K palette                                                        | Find (R-66): a button and Ctrl+K                                                           |
| Import many maps at once                                              | Dropped: Add map, one at a time                                                            |
| Undo, redo, save, conflicts                                           | Top bar; saving is automatic                                                               |
| Discard all changes                                                   | Dropped with the draft: undo steps back                                                    |
| Ruler, minimap                                                        | Not built: the player site has both                                                        |
| Help: list of shortcuts                                               | Dropped: every shortcut has a visible control that names it                                |
| Category lists, entity editing, Sync, paste, Preview, Publish         | Other phase 6 tickets                                                                      |

No "reveal wizard" exists in the old editor; its quick reveals are the fog line above.
