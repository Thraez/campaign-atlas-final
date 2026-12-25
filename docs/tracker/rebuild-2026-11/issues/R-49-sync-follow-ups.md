# R-49 Sync follow-ups from R-14

Status: done (#178, 2026-12-03; item 3 is Isak's design call)
Blocked by: -
Size: S
Branch: `fix-sync-followups`
Model: Opus

From `docs/TODO.md` section 3, the line "Sync follow-ups from R-14", three of its four items:

1. "the map-import wizard still reads `defaultWorldId`"
2. "`useMdImportFlow.ts:260` ends in a generic 'Import failed' toast"
3. "Sync writes notes before saving the sync map (`SyncMapNotSavedError` without a DM build)"

"sync-map lock edge cases" stays in `docs/TODO.md`: too vague to build.

## Acceptance criteria

- Item 1: the Map Import Wizard takes the world the way the Sync panel and `useMdImportFlow` do
  since R-14: the open map's world from the project (`importWorldId` in `AtlasPlacementEditor`),
  passed as a required `worldId`. No `defaultWorldId`, no `"default"` fallback. A plan with a map
  that has no world is blocked. The R-13 tripwire (`default-world-allowlist.test.ts`) now scans
  `src/atlas/import` too, with no allowlist entry for it.
- Item 2: an import that fails says what failed. A sync whose notes were saved but whose sync map
  wasn't (`SyncMapNotSavedError`) no longer reads "Import failed": it says the notes were saved,
  closes the modal and reloads, since the notes are on disk. Any other error shows its message's
  first line only (a YAML error's source excerpt, which can quote the note, stays out of the toast),
  capped in length.
- Item 3: investigate; build only if the fix is small and clear, else write the finding and a
  proposal here and keep the item in `docs/TODO.md`.

## Touches

`src/atlas/import/MapImportWizard.tsx`, `src/atlas/import/mapImport.ts`,
`src/pages/AtlasPlacementEditor.tsx` (one prop), `src/atlas/import/useMdImportFlow.ts`,
`src/test/build/default-world-allowlist.test.ts`, `src/test/atlas-map-import.test.ts`,
a hook test, `docs/TODO.md`.

No adversarial player-safety review needed: nothing here changes what visibility Sync writes.

## Done (2026-12-03)

- Item 1: `MapImportWizard` takes a required `worldId`, which the editor passes as `importWorldId`
  (the open map's world from the project, as the Sync panel and `useMdImportFlow` get it).
  `BuildPlanInput.worldId` and `defaultAssignment`'s `worldId` are required; the `"default"`
  fallback is gone. `validateImportPlan` blocks a map with no world. The R-13 tripwire scans
  `src/atlas/import` with no allowlist entry. Tests: `atlas-map-import.test.ts` ("the wizard's
  world (R-49)"); the blocking test and the tripwire (on both files) failed before the change.
- Item 2: `SyncMapNotSavedError` gets its own warning ("Saved N notes, but not the sync map", the
  error's text as description), and the modal closes and canon reloads, as after a success.
  Other errors (commit and vault scan) show `plainErrorMessage`: the first line, capped at 200
  characters. The DM rebuild's stderr, which can quote a note, is cut the same way in both rebuild
  warnings (`SyncMapNotSavedError` now carries `reason` and `rebuildError`), and a reload that fails
  after a map-less save shows "Reload failed" instead of escaping `commit`. Tests:
  `useMdImportFlow-failed-toast.test.ts`; six of seven failed before.
- Item 3: not built; finding and proposal below. Stays in `docs/TODO.md`.
- Not checked in a real browser (the wizard's blocked state only shows on a map with no world).

## Item 3: finding and proposal

`commitSync` (`src/atlas/sync/sync.ts`) writes the notes (`writeAtlasFiles`), then saves the sync
map (`saveSyncMap`); a failed save throws `SyncMapNotSavedError` with the notes already on disk.
The dev route `POST /__atlas/local/sync-map/world` refuses a world that `.local-atlas/atlas.json`
doesn't list ("no build"), and can also fail on lock contention or a write error. A failed DM
rebuild leaves the old `atlas.json` in place (the save route's 207 path), so "without a DM build"
is a state that existed before the sync wrote anything (the build file gone, or lacking the world,
while the editor still holds a loaded project). A check before writing would catch it.

Why it isn't built here: the small fixes each break something.

- Saving the current map unchanged first, as a probe, writes `.local-atlas/sync-map.json` while
  `hosting: public`; R-01 promises a refused sync writes nothing (`hosting-guard.test.ts`).
- Saving the new map first records notes that may then fail to write (conflict, rollback, the
  hosting guard); the next sync would classify them as unchanged and never write them.

Proposal (a design call for Isak, about S, Opus since it touches `scripts/`): a read-only probe.
`VaultPort.checkSyncMapWritable(worldId)`, backed by a dev route that runs the POST's checks
(world in the DM build, map file readable, no live lock) without writing, the CLI port's
`readDmWorldIds`, and a flag on the memory port. `commitSync` calls it before copying images or
writing notes whenever vault rows will be recorded, and refuses with "nothing was saved". The
race left (the build removed between the probe and the save) stays covered by
`SyncMapNotSavedError`, which now reads as a warning (item 2). Worth it only if the case shows up
in use: today it needs the DM build file to vanish under a running editor.

**Built in R-65 (2026-12-23)** as proposed: `VaultPort.checkSyncMapWritable`,
`GET /__atlas/local/sync-map/world` and `SyncMapNotWritableError`. Isak's call is still welcome.
