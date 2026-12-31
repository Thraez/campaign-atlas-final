# R-126 Three small fixes: the story sheet, `revealed.json`, fog off a map

Status: done (2026-12-31), a real phone not tried
Blocked by: none
Size: S
Model: Opus

From `docs/TODO.md`, section 4.

## What is wrong

1. **On a phone, pressing a pin folds the story sheet** to its strip and seals a secret that was opened. The sheet takes any
   press on the map as "show me the map", also one on a pin.
2. **`atlas/revealed.json` is missing** until something is shown to players in a new way, so their site asks for it and gets a 404.
3. **The editor says nothing when fog is cleared off a map set to be seen.** The map comes out to players at that moment.

## Done when

1. Another pin's story comes at the height the sheet had; the open story's own pin changes nothing; a secret opened in this
   visit stays open. The bare map still folds the sheet (R-78).
2. The build writes a valid file for every campaign, empty when nothing is new, and never an empty one over a real list. The
   safety scans accept it.
3. The editor gives the message it gives for anything else newly shown, with its Undo.

## What was built

1. `StorySheet` lets a press on a pin be. `pressPin` in `AtlasViewer.tsx` keeps the height, and the open pin adds no Back step,
   also when the story was opened by a link or search.
   An opened password secret is kept in memory only (`playerSecretsStore.ts`), by its sealed text: a reload seals it again,
   and so does **Forget on this device** on the secrets page, which is there as soon as something was opened or a key is set.
   Another open tab keeps its own opened text until it reloads.
2. `revealedJson` (`scripts/atlas/build/revealedRecord.ts`) always answers a list; the preview's own empty one is gone.
3. `mapsUncovered` (`src/editor/model/newlyShown.ts`), used by `warnNewlyShown.ts`: maps that were set to be seen already and
   that players see only now. A map ticked on purpose, or found just now, still gives no message.

## Decisions

- A pin with no story open, or beside the strip, brings the strip, as before (R-78). So does a pin that opens a map (R-83).
- An area with a note still folds the sheet: areas can cover the whole map, and there would be nowhere left to press.
- Opening a fogged map also uncovers the maps set to be seen inside it, so that now gives the message too, for those only.
